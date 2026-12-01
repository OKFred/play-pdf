import http from "node:http";
import net from "node:net";
import { Duplex } from "node:stream";
import { randomInt } from "node:crypto";
import { EgressError, Policy } from "./policy";

export const firstProxyPort = 19305;
export const lastProxyPort = 19404;
const loopback = "127.0.0.1";

function headers(input: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
    const result = { ...input };
    const hop = (input.connection || "").toLowerCase().split(",").map(x => x.trim());
    for (const key of [...hop, "connection", "proxy-connection", "proxy-authorization", "proxy-authenticate",
        "keep-alive", "transfer-encoding", "upgrade", "trailer", "te"]) delete result[key];
    return result;
}

type Session = { failure?: EgressError; pending: Set<Promise<unknown>>; closed: boolean };

export async function openProxy(policy: Policy) {
    // One listener per render also covers embedded resources where Chromium
    // suppresses HTTP proxy authentication challenges.
    const server = http.createServer();
    const session: Session = { pending: new Set(), closed: false };
    const clients = new Set<net.Socket>();
    server.on("connection", socket => {
        clients.add(socket);
        socket.once("close", () => clients.delete(socket));
    });
    async function connect(session: Session, host: string, targetPort: number): Promise<net.Socket> {
        const work = (async () => {
            try {
                const addresses = await policy(host);
                // The broker is infrastructure, and can never be an upstream destination.
                if (targetPort >= firstProxyPort && targetPort <= lastProxyPort && addresses.includes(loopback)) throw new EgressError(403);
                for (const address of addresses) {
                    if (session.closed) throw new EgressError(502);
                    try {
                        return await new Promise<net.Socket>((resolve, reject) => {
                            const socket = net.connect({ host: address, port: targetPort, family: net.isIP(address) });
                            const timer = setTimeout(() => socket.destroy(new Error("Connection timed out")), 5000);
                            socket.once("error", reject);
                            socket.once("close", () => clearTimeout(timer));
                            socket.once("connect", () => { clearTimeout(timer); resolve(socket); });
                        });
                    } catch { /* A different approved address may still be reachable. */ }
                }
                throw new EgressError(502);
            } catch (cause) {
                const error = cause instanceof EgressError ? cause : new EgressError(502);
                if (!session.failure || error.status === 403) session.failure = error;
                throw error;
            }
        })();
        session.pending.add(work);
        try { return await work; } finally { session.pending.delete(work); }
    }

    server.on("request", async (req, res) => {
        try {
            const target = new URL(req.url || "");
            if (target.protocol !== "http:" || target.username || target.password) throw new EgressError(403);
            const socket = await connect(session, target.hostname, Number(target.port || 80));
            if (res.destroyed) { socket.destroy(); return; }
            const upstream = http.request({
                method: req.method, host: socket.remoteAddress, port: socket.remotePort,
                path: target.pathname + target.search, headers: { ...headers(req.headers), host: target.host },
                createConnection: () => socket,
            }, reply => {
                res.writeHead(reply.statusCode || 502, headers(reply.headers));
                reply.pipe(res);
                reply.on("error", () => res.destroy());
            });
            upstream.on("error", () => {
                if (!res.headersSent) res.writeHead(502);
                res.end();
            });
            res.once("close", () => upstream.destroy());
            req.pipe(upstream);
        } catch (cause) {
            const error = cause instanceof EgressError ? cause : new EgressError(502);
            if (!session.failure || error.status === 403) session.failure = error;
            res.writeHead(error.status).end();
        }
    });
    server.on("connect", async (req, client, head) => {
        client.on("error", () => client.destroy());
        try {
            const authority = req.url || "";
            if (!/^(?:\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9._-]+):\d+$/.test(authority)) throw new EgressError(403);
            const target = new URL("http://" + authority);
            const socket = await connect(session, target.hostname, Number(authority.slice(authority.lastIndexOf(":") + 1)));
            if (client.destroyed) { socket.destroy(); return; }
            client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            if (head.length) socket.write(head);
            socket.pipe(client).pipe(socket);
            client.once("close", () => socket.destroy());
            socket.once("close", () => client.destroy());
            socket.on("error", () => client.destroy());
        } catch (cause) {
            const error = cause instanceof EgressError ? cause : new EgressError(502);
            if (!session.failure || error.status === 403) session.failure = error;
            client.end("HTTP/1.1 " + error.status + " Request Failed\r\nContent-Length: 0\r\n\r\n");
        }
    });
    server.on("clientError", (_error, socket: Duplex) => socket.destroy());
    const size = lastProxyPort - firstProxyPort + 1;
    const start = randomInt(size);
    for (let index = 0; index < size; index++) {
        const port = firstProxyPort + ((start + index) % size);
        try {
            await new Promise<void>((resolve, reject) => {
                server.once("error", reject);
                server.listen(port, loopback, () => { server.off("error", reject); resolve(); });
            });
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") continue;
            throw error;
        }
        return {
            proxy: { server: "http://" + loopback + ":" + port, bypass: "<-loopback>" },
            async finish() {
                server.close();
                for (const client of clients) client.destroy();
                await Promise.allSettled([...session.pending]);
                session.closed = true;
                if (session.failure) throw session.failure;
            },
        };
    }
    throw new Error("All renderer proxy ports are in use");
}
