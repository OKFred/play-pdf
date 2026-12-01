import express from "express";
import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createPolicy, EgressError, Policy } from "./policy";
import { openProxy, firstProxyPort, lastProxyPort } from "./proxy";
import type { RenderInput } from "./render";
import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";

function renderWorker(job: RenderInput): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const isolated = process.env.PDF_WORKER_ISOLATED === "1";
        const worker = fork(path.join(__dirname, "render" + path.extname(__filename)), [], {
            serialization: "advanced",
            stdio: ["ignore", "ignore", "ignore", "ipc"],
            ...(isolated ? { uid: 12345, gid: 12345, env: {
                PATH: process.env.PATH, HOME: "/tmp", LANG: process.env.LANG,
                PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
            }} : {}),
        });
        worker.once("error", reject);
        worker.once("exit", () => reject(new Error("Renderer stopped")));
        worker.once("message", (result: { pdf?: Buffer }) => {
            if (result.pdf) resolve(result.pdf);
            else reject(new Error("Failed to render PDF"));
        });
        worker.send(job);
    });
}

export function createApp(policy: Policy): express.Express {
const app = express();
const revision = readFileSync(path.join(__dirname, "../build-revision.txt"), "utf8").trim();
if (/^[0-9a-f]{40}$/.test(revision)) {
    app.use((_req, res, next) => { res.set("X-One-Dev-Revision", revision); next(); });
}

// Swagger/OpenAPI 3.1 配置
const swaggerOptions = {
    definition: {
        openapi: "3.1.0",
        info: {
            title: "Play PDF API",
            version: "1.0.0",
            description: "PDF generation service using Playwright",
        },
        servers: [
            {
                url: "http://localhost:3001",
                description: "Local server",
            },
            {
                url: "/",
                description: "Current server",
            },
        ],
    },
    apis: [__filename], // 只扫描本文件的JSDoc
};
const swaggerSpec = swaggerJsdoc(swaggerOptions);

// /doc.json 返回OpenAPI JSON
app.get("/doc.json", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.send(swaggerSpec);
});

// /doc 返回Swagger UI页面
app.use("/doc", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
setTimeout(() => {
    console.log("Swagger UI available at http://localhost:3000/doc");
}, 0);
app.use(express.json({ limit: "2mb" }));

/**
 * @openapi
 * /api/print-pdf:
 *   post:
 *     summary: 生成PDF文件
 *     description: 根据传入的url和storageState生成PDF，支持截图模式和A4模式。
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               url:
 *                 type: string
 *                 description: 需要生成PDF的页面URL
 *                 example: "https://example.com"
 *               storageState:
 *                 type: object
 *                 description: Playwright浏览器上下文的storageState对象
 *               useA4:
 *                 type: boolean
 *                 description: 是否使用A4纸张格式
 *                 default: false
 *               useScreenshot:
 *                 type: boolean
 *                 description: 是否使用截图模式
 *                 default: false
 *               cssSelector:
 *                 type: string
 *                 description: 可选，指定截图的CSS选择器
 *                 example: ""
 *               html:
 *                 type: string
 *                 description: 可选，直接渲染的HTML内容。如果提供此参数，将忽略url参数
 *                 example: "<html><body><h1>Hello World from HTML!</h1><p>This is a test PDF generated from HTML content.</p><img src='https://www.baidu.com/img/PCtm_d9c8750bed0b3c7d089fa7d55720d6cf.png' /></body></html>"
 *             required:
 *               - url
 *     responses:
 *       200:
 *         description: 返回生成的PDF文件
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: 请求参数缺失
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *       403:
 *         description: A destination matched the configured network policy.
 *       502:
 *         description: Destination lookup or connection failed.
 *       500:
 *         description: 生成PDF失败
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 */
app.post("/api/print-pdf", async (req, res) => {
    let { url, storageState, useA4, useScreenshot, cssSelector, html } = req.body;
    // 如果传入cssSelector，则强制使用截图模式
    if (cssSelector) {
        useScreenshot = true;
    }

    // 参数验证：必须提供 url 或 html 其中之一
    if (!url && !html) {
        return res.status(400).json({ message: "Missing url or html parameter" });
    }

    // 如果提供了 url，进行 URL 格式验证
    if (url) {
        try {
            const parsedUrl = new URL(url);
            if (!(parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:")) {
                return res.status(400).json({ message: "Invalid url: only http(s) is allowed" });
            }
        } catch (e) {
            return res.status(400).json({ message: "Invalid url format" });
        }
    }

    if (storageState != null && (typeof storageState !== "object" || Array.isArray(storageState))) {
        return res.status(400).json({ message: "storageState must be an object" });
    }
    try {
        const session = await openProxy(policy);
        let pdfBuffer: Buffer;
        try {
            pdfBuffer = await renderWorker({ url, html, storageState, cssSelector, useScreenshot, useA4, proxy: session.proxy });
        } finally {
            await session.finish();
        }
        res.set({
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="output.pdf"',
            "Content-Length": pdfBuffer.length,
        });
        res.send(pdfBuffer);
    } catch (err) {
        if (err instanceof EgressError) return res.status(err.status).json({ message: err.message });
        res.status(500).json({ message: "Failed to generate PDF" });
    }
});

app.all("/", (req, res) => {
    res.send("Play PDF Server is running. Visit /doc for API documentation.");
});

return app;
}

if (require.main === module) {
    const policy = createPolicy(process.env);
    if (process.env.NODE_ENV === "production" &&
        (process.platform !== "linux" || process.getuid?.() !== 0 || process.env.PDF_WORKER_ISOLATED !== "1")) {
        throw new Error("Production requires the container entrypoint to install the renderer network policy");
    }
    const port = Number(process.env.PORT || 3000);
    if (port >= firstProxyPort && port <= lastProxyPort) throw new Error("PORT overlaps the private proxy range");
    createApp(policy).listen(port, () => console.log("PDF server listening on port " + port));
}
