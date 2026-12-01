import http from "node:http";
import { AddressInfo } from "node:net";
import { createPolicy } from "../src/policy";
import type { createApp as appType } from "../src/index";

const createApp: typeof appType = require("../dist/index").createApp;
// Use the built policy too, so the exported EgressError has the same class identity.
const policy: typeof createPolicy = require("../dist/policy").createPolicy;
let fixture: http.Server, api: http.Server;
let origin: string, upstream: string;
let seenHosts: string[] = [];

async function listen(server: http.Server) {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    return (server.address() as AddressInfo).port;
}
async function close(server: http.Server) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
}

beforeAll(async () => {
    fixture = http.createServer((req, res) => {
        seenHosts.push(req.headers.host || "");
        if (req.url === "/redirect") {
            res.writeHead(302, { location: "http://denied.test/image" }).end();
        } else {
            res.writeHead(200, { "content-type": "text/html" }).end("<h1>Local fixture</h1>");
        }
    });
    upstream = "http://allowed.test:" + await listen(fixture);
    const application = createApp(policy({ IPV4_CIDR_BLACKLIST: "192.0.2.0/24", IPV6_CIDR_BLACKLIST: "2001:db8::/32" },
        async host => {
            if (host === "allowed.test") return ["127.0.0.1"];
            if (host === "denied.test") return ["127.0.0.1", "2001:db8::20"];
            if (host === "denied4.test") return ["192.0.2.5"];
            return [];
        }));
    api = http.createServer(application);
    origin = "http://127.0.0.1:" + await listen(api);
});

afterAll(async () => { if(api) await close(api); if(fixture) await close(fixture); });
jest.setTimeout(60000);

async function print(input: object) {
    return fetch(origin + "/api/print-pdf", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(input) });
}
it("pins the connection to the fixture address, preserves Host and returns a PDF", async () => {
    const response = await print({ url: upstream + "/allowed", storageState: {} });
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(seenHosts).toContain(new URL(upstream).host);
});
it("renders inline screenshot content without external resources", async () => {
    const response = await print({ html: "<h1>Inline fixture</h1>", cssSelector: "h1", useA4: true });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
});
it.each([
    [{ url: "https://denied4.test/" }, 403],
    [{ url: "http://denied.test/" }, 403],
    [{ html: '<img src="http://denied.test/image">' }, 403],
    [{ html: '<iframe src="https://unresolved.test/"></iframe>' }, 502],
])("propagates destination errors for %p", async (input, status) => {
    const response = await print(input);
    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await response.json()).toEqual({
        message: status === 403 ? "Destination blocked by network policy" : "Destination lookup or connection failed",
    });
});
it("applies the policy to redirects", async () => {
    expect((await print({url: upstream + "/redirect"})).status).toBe(403);
});

it("does not contact any DNS answer when the same host also resolves into the blacklist", async () => {
    const target = new URL(upstream);
    target.hostname = "denied.test";
    const allowedUpstreamRequests = seenHosts.length;
    const response = await print({ url: target.toString() });
    expect(response.status).toBe(403);
    expect(seenHosts).toHaveLength(allowedUpstreamRequests);
});
