import { chromium, BrowserContextOptions, LaunchOptions } from "playwright";

export type RenderInput = {
    url?: string;
    html?: string;
    cssSelector?: string;
    useScreenshot?: boolean;
    useA4?: boolean;
    storageState?: Exclude<BrowserContextOptions["storageState"], string>;
    proxy: NonNullable<LaunchOptions["proxy"]>;
};

async function render(job: RenderInput) {
    const { url, html, storageState, cssSelector, useScreenshot, useA4 } = job;
    const browser = await chromium.launch({
        proxy: job.proxy,
        args: [
            "--disable-quic",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
            "--window-size=1920,1080", // 设置初始窗口大小
            "--disable-blink-features=AutomationControlled", // anti-antibot
        ],
    });
    try {
        const context = await browser.newContext({ storageState, serviceWorkers: "block" });
        const page = await context.newPage();
        await page.setViewportSize({ width: 1920, height: 1080 });

        if (html) {
            // 如果提供了 HTML 内容，直接设置页面内容
            await page.setContent(html, { waitUntil: "domcontentloaded" });
        } else {
            // 否则访问 URL
            await page.goto(url!, { waitUntil: "domcontentloaded" });
        }

        await new Promise((r) => setTimeout(r, 5000)); // 等待额外的5秒，确保页面完全加载

        let pdfBuffer: Buffer;
        if (useScreenshot) {
            let screenshotBuffer: Buffer;
            if (cssSelector) {
                // 只截取第一个匹配的元素
                const elementHandle = await page.$(cssSelector);
                if (!elementHandle) {
                    throw new Error(`Selector '${cssSelector}' not found on page`);
                }
                screenshotBuffer = await elementHandle.screenshot();
                await elementHandle.dispose();
            } else {
                // 全页截图
                screenshotBuffer = await page.screenshot({ fullPage: true });
            }
            const base64Img = screenshotBuffer.toString("base64");
            const dataUrl = `data:image/png;base64,${base64Img}`;

            // 2. 新建页面，插入图片
            const imgPage = await context.newPage();
            const html = `<html><body style=\"margin:0;padding:0;\"><img id='simg' src='${dataUrl}' style='width:100%;height:auto;display:block;'/></body></html>`;
            await imgPage.setContent(html, { waitUntil: "load" });

            // 3. 获取图片原始尺寸（通过页面js）
            const { imgWidth, imgHeight } = await imgPage.evaluate(() => {
                return new Promise<{ imgWidth: number; imgHeight: number }>((resolve) => {
                    const img = document.getElementById("simg") as HTMLImageElement;
                    if (img && img.complete) {
                        resolve({ imgWidth: img.naturalWidth, imgHeight: img.naturalHeight });
                    } else if (img) {
                        img.onload = () => {
                            resolve({ imgWidth: img.naturalWidth, imgHeight: img.naturalHeight });
                        };
                    } else {
                        resolve({ imgWidth: 1920, imgHeight: 1080 });
                    }
                });
            });

            // 4. 设置PDF参数
            let pdfConfigObj = {
                printBackground: true,
                displayHeaderFooter: false,
            } as Parameters<typeof page.pdf>[0];
            if (useA4) {
                pdfConfigObj = { ...pdfConfigObj, format: "A4" };
            } else {
                // 用图片原始尺寸
                pdfConfigObj = {
                    ...pdfConfigObj,
                    width: `${imgWidth}px`,
                    height: `${imgHeight}px`,
                };
            }
            pdfBuffer = await imgPage.pdf(pdfConfigObj);
            await imgPage.close();
        } else {
            let pdfConfigObj = {
                printBackground: true,
                displayHeaderFooter: true,
            } as Parameters<typeof page.pdf>[0];
            if (useA4) {
                pdfConfigObj = { ...pdfConfigObj, format: "A4" };
            } else {
                pdfConfigObj = { ...pdfConfigObj, width: "1920px" };
            }
            pdfBuffer = await page.pdf(pdfConfigObj);
        }

        return pdfBuffer;
    } finally {
        await browser.close();
    }
}

process.once("message", async (job: RenderInput) => {
    try {
        const pdf = await render(job);
        process.send!({ pdf }, () => process.disconnect());
    } catch {
        process.send!({ failed: true }, () => process.disconnect());
    }
});
