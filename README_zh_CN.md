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

测试使用本地 HTTP 与 TLS 服务、OpenSSL、IPv4/IPv6 回环地址及 Playwright Chromium，在内存中检查生成的 PDF，并验证被拒绝的目标收到零个连接。

### 本地构建与启动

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
docker compose up --build -d
```

服务将在 `http://localhost:3001` 上运行。

### 手动构建镜像

```bash
docker build -t play-pdf .
docker run --cap-add NET_ADMIN -p 3001:3001 play-pdf
```

生产部署使用镜像自带的入口。它先为渲染进程的专用 UID 配置 IPv4、IPv6 出站规则，再撤销网络管理能力。Chromium 仅能连接当前容器中为每次渲染分配的代理。应用保留回环端口 19305–19404。用 `bash tests/docker-smoke.sh play-pdf` 可在一次性隔离网络内验收已构建的镜像。

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000`（开发）/ `3001`（Docker） | 服务监听端口 |
| `NODE_ENV` | — | Docker 中设为 `production` |
| `IPV4_CIDR_BLACKLIST` | 空 | 逗号分隔的 IPv4 CIDR，例如 `192.0.2.0/24,198.51.100.5/32` |
| `IPV6_CIDR_BLACKLIST` | 空 | 逗号分隔的 IPv6 CIDR，例如 `2001:db8::/32` |

变量未设置或为空时，该地址族不增加规则。条目两侧允许空格，错误条目或地址族不符会阻止启动，并指出对应配置项。IPv4 映射的 IPv6 地址按 IPv4 规则判断。代理检查所有 A 和 AAAA 记录，直接连接已核准的数值地址，并保留原始 HTTP Host 或 TLS 隧道的主机名和证书校验。主文档、重定向和 HTML 子资源均执行同一策略。任一目标命中时整单返回 403。DNS 失败、无地址或上游连接失败时返回 502。

---

## 项目结构

```
play-pdf/
├── src/
│   ├── index.ts          # HTTP API 及 Swagger 文档
│   ├── render.ts         # Chromium PDF 渲染
│   ├── policy.ts         # DNS 与 CIDR 校验
│   └── proxy.ts          # HTTP 与 HTTPS CONNECT 代理
├── tests/
│   ├── print-pdf.test.ts # Jest 集成测试
│   └── tunnel.test.ts    # 双栈连接和 TLS 身份校验
├── dist/                 # 编译后的 JS（build 后生成）
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

---

## 许可证

[ISC](https://opensource.org/licenses/ISC)
