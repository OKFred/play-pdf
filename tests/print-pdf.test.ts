import fs from "fs";
import path from "path";
import { spawn, ChildProcess } from "child_process";
import { once } from "events";

const port = process.env.PORT || "3000";
const base = `http://127.0.0.1:${port}`;
let server: ChildProcess;

beforeAll(async () => {
    server = spawn(process.execPath, [path.join(__dirname, "../dist/index.js")], {
        env: { ...process.env, PORT: port },
        stdio: "inherit",
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        if (server.exitCode !== null) {
            throw new Error(`PDF service exited with code ${server.exitCode}`);
        }
        const doc = await fetch(base + "/doc.json", { signal: AbortSignal.timeout(1000) }).catch(() => null);
        if (doc?.ok) {
            const spec = await doc.json() as { info?: { title?: string } };
            if (spec.info?.title === "Play PDF API") return;
        }
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error("PDF service did not become ready");
}, 20000);

afterAll(async () => {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, "close");
    server.kill("SIGTERM");
    const timeout = setTimeout(() => server.kill("SIGKILL"), 2000);
    try {
        await closed;
    } finally {
        clearTimeout(timeout);
    }
});

describe("POST /api/print-pdf", () => {
    it("renders a local HTML fixture as a PDF", async () => {
        const response = await fetch(base + "/api/print-pdf", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ html: "<h1>One Dev pilot PDF</h1>", useA4: true }),
            signal: AbortSignal.timeout(55000),
        });
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/pdf");
        const pdf = Buffer.from(await response.arrayBuffer());
        expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
        expect(pdf.subarray(-16).toString()).toContain("%%EOF");
        const output = process.env.PLAY_PDF_OUTPUT || path.join(__dirname, "../test-results/pilot.pdf");
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.writeFileSync(output, pdf);
    }, 60000);
});
