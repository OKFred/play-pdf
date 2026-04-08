# play-pdf

> 基于 [Playwright](https://playwright.dev/) 和 [Express](https://expressjs.com/) 的 PDF 生成微服务。

[English](./README.md)

---

## 功能特性

- 🌐 **URL 转 PDF** — 访问任意 HTTP/HTTPS 页面并导出为 PDF
- 🖼️ **截图转 PDF** — 对整个页面截图并嵌入 PDF
- 🔲 **CSS 选择器支持** — 通过 CSS 选择器仅截取指定的 DOM 元素
- 📄 **HTML 转 PDF** — 直接渲染 HTML 内容为 PDF，无需 URL
- 📐 **灵活的纸张大小** — 支持 A4 格式或按页面原始宽度输出
- 🔐 **认证状态透传** — 通过 Playwright `storageState`（Cookie & localStorage）访问需要登录的页面
- 📚 **Swagger UI** — 内置交互式 API 文档，访问 `/doc` 即可使用

---

## 技术栈

| 层级 | 技术 |
|------|------|
| 运行时 | Node.js + TypeScript |
| HTTP 服务器 | Express |
| 浏览器自动化 | Playwright（Chromium） |
| API 文档 | swagger-jsdoc + swagger-ui-express |
| 测试 | Jest |
| 包管理器 | pnpm |

---

## 快速开始

### 环境要求

- Node.js ≥ 18
- pnpm

### 安装依赖

```bash
pnpm install
```

> 首次运行需要安装 Chromium 浏览器：
> ```bash
> npx playwright install chromium
> ```

### 开发模式

```bash
pnpm run dev
```

服务默认运行在 `http://localhost:3000`：

```
PDF server listening at http://localhost:3000
Swagger UI available at http://localhost:3000/doc
```

### 运行测试

```bash
pnpm run test
```

测试套件会自动启动开发服务器，调用 `POST /api/print-pdf` 接口，并将结果保存到 `tests/output.pdf`。

### 构建与生产启动

```bash
pnpm run build   # TypeScript 编译 → dist/
pnpm run start   # 编译并运行 dist/index.js
```

---

## API 文档

### `POST /api/print-pdf`

根据 URL 或原始 HTML 内容生成 PDF。

**请求体** (`application/json`):

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `url` | `string` | ✅（与 `html` 二选一） | 需要渲染的页面 URL（仅支持 http/https） |
| `html` | `string` | ✅（与 `url` 二选一） | 直接渲染的 HTML 内容，提供后忽略 `url` 参数 |
| `storageState` | `object` | ❌ | Playwright `storageState`，用于访问需要登录的页面 |
| `useA4` | `boolean` | ❌ | 使用 A4 纸张格式（默认：`false`） |
| `useScreenshot` | `boolean` | ❌ | 截图模式，将截图嵌入 PDF（默认：`false`） |
| `cssSelector` | `string` | ❌ | CSS 选择器，仅截取指定元素（自动启用截图模式） |

**响应**:

| 状态码 | 说明 |
|--------|------|
| `200` | `application/pdf` 二进制流 |
| `400` | 参数缺失或格式错误 |
| `500` | PDF 生成失败 |

**示例（cURL - URL 转 PDF）**:

```bash
curl -X POST http://localhost:3000/api/print-pdf \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}' \
  --output example.pdf
```

**示例（直接渲染 HTML）**:

```bash
curl -X POST http://localhost:3000/api/print-pdf \
  -H "Content-Type: application/json" \
  -d '{"html": "<html><body><h1>你好，PDF！</h1></body></html>"}' \
  --output hello.pdf
```

### `GET /doc`

打开内置的 Swagger UI，可在线查看并测试所有接口。

### `GET /doc.json`

返回原始 OpenAPI 3.1 JSON 规范文件。

---

## Docker 部署

### 使用 Docker Compose

```bash
docker-compose up -d
```

服务将在 `http://localhost:3001` 上运行。

### 手动构建镜像

```bash
docker build -t play-pdf .
docker run -p 3001:3001 play-pdf
```

> Dockerfile 使用 `npmmirror.com` 国内镜像源，并仅安装 Chromium 浏览器以减小镜像体积。

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000`（开发）/ `3001`（Docker） | 服务监听端口 |
| `NODE_ENV` | — | Docker 中设为 `production` |

---

## 项目结构

```
play-pdf/
├── src/
│   └── index.ts          # Express 应用 + Playwright PDF 逻辑 + Swagger 文档
├── tests/
│   ├── print-pdf.test.ts # Jest 集成测试
│   └── output.pdf        # 测试生成的 PDF 文件
├── dist/                 # 编译后的 JS（build 后生成）
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

---

## 许可证

[ISC](https://opensource.org/licenses/ISC)