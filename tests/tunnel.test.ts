import http from "node:http";
import net, { AddressInfo } from "node:net";
import tls from "node:tls";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createPolicy } from "../src/policy";
import { openProxy } from "../src/proxy";

async function listen(server: net.Server, address: string) {
    const ready = once(server, "listening");
    server.listen(0, address);
    await ready;
    return (server.address() as AddressInfo).port;
}

type Tunnel = { status: number | undefined; socket: net.Socket };
function tunnel(proxy: string, authority: string): Promise<Tunnel> {
    return new Promise((resolve, reject) => {
        const request = http.request(proxy, { method: "CONNECT", path: authority });
        request.once("connect", (res, socket) => resolve({ status: res.statusCode, socket }));
        request.once("error", reject);
        request.end();
    });
}

it.each(["127.0.0.1", "::1"])("permits an actual %s fixture and opens zero sockets when its CIDR is denied", async address => {
    let connections = 0;
    const fixture = net.createServer(socket => { connections++; socket.end("fixture"); });
    const port = await listen(fixture, address);
    const host = "fixture.test:" + port;
    const lookup = async () => [address];
    const allowed = await openProxy(createPolicy({}, lookup));
    const denied = await openProxy(createPolicy({
        IPV4_CIDR_BLACKLIST: "127.0.0.1/32", IPV6_CIDR_BLACKLIST: "::1/128",
    }, lookup));
    try {
        const first = await tunnel(allowed.proxy.server, host);
        expect(first.status).toBe(200);
        first.socket.destroy();
        expect(connections).toBe(1);
        const second = await tunnel(denied.proxy.server, host);
        expect(second.status).toBe(403);
        second.socket.destroy();
        expect(connections).toBe(1);
    } finally {
        await allowed.finish();
        await expect(denied.finish()).rejects.toMatchObject({ status: 403 });
        fixture.close();
    }
});

it("keeps TLS SNI and certificate verification on the original name while dialing only the approved IP", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "play-pdf-certificate-"));
    const keyFile = path.join(dir, "key.pem"), certFile = path.join(dir, "cert.pem");
    let server: tls.Server | undefined;
    const answers = jest.fn().mockResolvedValueOnce(["127.0.0.1"]);
    const broker = await openProxy(createPolicy({}, answers));
    try {
        execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-subj", "/CN=secure.test", "-addext", "subjectAltName=DNS:secure.test",
            "-out", certFile, "-keyout", keyFile], { stdio: "ignore" });
        const cert = fs.readFileSync(certFile), key = fs.readFileSync(keyFile);
        let observedSni = "";
        server = tls.createServer({ key, cert, SNICallback(name, cb) {
            observedSni = name;
            cb(null, tls.createSecureContext({ key, cert }));
        } }, connection => connection.end("local TLS fixture"));
        const port = await listen(server, "127.0.0.1");
        const result = await tunnel(broker.proxy.server, "secure.test:" + port);
        expect(result.status).toBe(200);
        const client = tls.connect({ socket: result.socket, servername: "secure.test", ca: cert, rejectUnauthorized: true });
        await once(client, "secureConnect");
        expect(client.authorized).toBe(true);
        expect(observedSni).toBe("secure.test");
        expect(answers.mock.calls).toEqual([["secure.test"]]);
        client.destroy();
    } finally {
        await broker.finish();
        server?.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
