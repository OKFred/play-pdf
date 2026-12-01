# play-pdf

> A PDF generation microservice powered by [Playwright](https://playwright.dev/) and [Express](https://expressjs.com/).

[中文文档](./README_zh_CN.md)

---

## Features

- 🌐 **URL to PDF** — Navigate to any HTTP/HTTPS URL and export it as a PDF
- 🖼️ **Screenshot to PDF** — Capture a full-page screenshot and embed it in a PDF
- 🔲 **CSS Selector support** — Screenshot only a specific DOM element via a CSS selector
- 📄 **HTML to PDF** — Render raw HTML content directly into a PDF (no URL required)
- 📐 **Flexible paper size** — Choose A4 format or native page-width output
- 🔐 **Auth state passthrough** — Pass Playwright `storageState` (cookies & localStorage) to access authenticated pages
- 📚 **Swagger UI** — Interactive API documentation available at `/doc`

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js + TypeScript |
| HTTP Server | Express |
| Browser Automation | Playwright (Chromium) |
| API Docs | swagger-jsdoc + swagger-ui-express |
| Test | Jest |
| Package Manager | pnpm |

---

## Getting Started

### Prerequisites

- Node.js ≥ 18
- pnpm

### Installation

```bash
pnpm install
```

> Playwright will need Chromium to be installed the first time. Run:
> ```bash
> npx playwright install chromium
> ```

### Development

```bash
pnpm run dev
```

The server starts at `http://localhost:3000` by default.

```
PDF server listening at http://localhost:3000
Swagger UI available at http://localhost:3000/doc
```

### Run Tests

```bash
pnpm run test
```

The tests use local HTTP and TLS fixtures, OpenSSL, IPv4/IPv6 loopback and Playwright Chromium. They check the generated PDF in memory and verify that denied destinations receive zero connections.

### Build & Start Locally

```bash
pnpm run build   # compile TypeScript → dist/
pnpm run start   # build + run dist/index.js
```

---

## API Reference

### `POST /api/print-pdf`

Generate a PDF from a URL or raw HTML.

**Request Body** (`application/json`):

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `url` | `string` | ✅ (or `html`) | Page URL to render (http/https only) |
| `html` | `string` | ✅ (or `url`) | Raw HTML content to render. Overrides `url` when provided |
| `storageState` | `object` | ❌ | Playwright `storageState` for authenticated sessions |
| `useA4` | `boolean` | ❌ | Use A4 paper format (default: `false`) |
| `useScreenshot` | `boolean` | ❌ | Capture as screenshot instead of native PDF (default: `false`) |
| `cssSelector` | `string` | ❌ | CSS selector to screenshot a single element (auto-enables `useScreenshot`) |

**Responses**:

| Status | Description |
|--------|-------------|
| `200` | `application/pdf` binary stream |
| `400` | Missing/invalid parameters |
| `500` | PDF generation failed |

**Example (cURL)**:

```bash
curl -X POST http://localhost:3000/api/print-pdf \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}' \
  --output example.pdf
```

**Example (Render HTML directly)**:

```bash
curl -X POST http://localhost:3000/api/print-pdf \
  -H "Content-Type: application/json" \
  -d '{"html": "<html><body><h1>Hello PDF!</h1></body></html>"}' \
  --output hello.pdf
```

### `GET /doc`

Opens the interactive Swagger UI for exploring and testing the API.

### `GET /doc.json`

Returns the raw OpenAPI 3.1 JSON specification.

---

## Docker

### Build & Run with Docker Compose

```bash
docker compose up --build -d
```

The service will be available at `http://localhost:3001`.

### Build Image Manually

```bash
docker build -t play-pdf .
docker run --cap-add NET_ADMIN -p 3001:3001 play-pdf
```

The Linux image installs IPv4 and IPv6 output rules for its dedicated renderer UID at startup, then drops the network administration capability. Chromium can reach only the per-render proxy on loopback. The API reserves TCP ports 19305–19404 for these proxies. Use the image entrypoint in production. To smoke-test a built image using only disposable local fixtures, run `bash tests/docker-smoke.sh play-pdf`.

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` (dev) / `3001` (Docker) | Port the server listens on |
| `NODE_ENV` | — | Set to `production` in Docker |
| `IPV4_CIDR_BLACKLIST` | empty | Comma-separated IPv4 CIDRs, for example `192.0.2.0/24,198.51.100.5/32` |
| `IPV6_CIDR_BLACKLIST` | empty | Comma-separated IPv6 CIDRs, for example `2001:db8::/32` |

An unset or blank list adds no rules for that family. Whitespace around entries is accepted. A malformed entry or wrong address family stops startup and identifies the variable. IPv4-mapped IPv6 destinations use the IPv4 list. The broker resolves all A and AAAA answers and connects to an approved numeric address while preserving the HTTP Host or the TLS tunnel with its original hostname and certificate checks. The same policy covers page navigation, redirects and HTML subresources. A match returns 403 for the entire render. A failed lookup, empty DNS answer or failed upstream connection returns 502.

---

## Project Structure

```
play-pdf/
├── src/
│   ├── index.ts          # HTTP API and Swagger docs
│   ├── render.ts         # Chromium PDF worker
│   ├── policy.ts         # DNS and CIDR checks
│   └── proxy.ts          # HTTP and HTTPS CONNECT proxy
├── tests/
│   ├── print-pdf.test.ts # Jest integration test
│   └── tunnel.test.ts    # Dual-stack connections and TLS identity
├── dist/                 # Compiled JS (after build)
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

---

## License

[ISC](https://opensource.org/licenses/ISC)
