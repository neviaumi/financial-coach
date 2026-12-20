# Financial Coach

A personal finance platform combining shared local file storage for uploaded
bank statements, a host-native event-driven consolidation worker powered by the
`agy` CLI and PostgreSQL job queuing, a Node.js + Hono REST API server, and a
Vite + Lit Web Client dashboard deployed behind Traefik.

## Overview

Financial Coach consolidates user-uploaded PDF bank statements stored in the
shared local file storage service (`storage-api` under `expense/Statements/`)
into a unified monthly statement (`YYYY-MM.json` and `YYYY-MM.pdf`) complete
with spending classifications and AI financial coaching insights. Consolidation
runs on demand when triggered via the HTTP API (`POST /api/consolidations`),
making it easy to trigger from mobile or desktop clients without scheduled
sidecars or daily cloud sync jobs.

## Architecture

The project is organized as an NPM workspace monorepo with two Docker Compose
containers (`financial-coach-server` and `financial-coach-client`) behind the
shared Traefik reverse proxy (`https://finance.home.handy-david.dev`) plus one
host-native `systemd` user service (`financial-coach-worker`) that invokes the
authenticated host `agy` CLI (matching `my-assistent-poc`):

```mermaid
graph TD
    Client["Mobile / Desktop Client"] -- "POST /api/consolidations" --> Server["financial-coach-server (:8084)"]
    Server -- "Enqueue (PENDING)" --> Queue[("PostgreSQL 18 (queue.messages)")]
    Queue -- "LISTEN queue_pending / SKIP LOCKED" --> Worker["financial-coach-worker (host systemd)"]
    Worker -- "Read raw PDFs" --> Storage["Shared File Storage (storage-api)"]
    Worker -- "Extract & classify (agy --print)" --> Agy["Host agy CLI (/usr/bin/agy)"]
    Worker -- "Print PDF (CDP)" --> Browser["Shared Headless Browser (:9222)"]
    Worker -- "PUT Consolidated YYYY-MM.{json,pdf}" --> Storage
    Traefik["Traefik Reverse Proxy (finance.home.handy-david.dev)"] -- "PathPrefix(/api)" --> Server
    Traefik -- "/*" --> Web["financial-coach-client (:8081)"]
    Server -- "GET Consolidated YYYY-MM.{json,pdf}" --> Storage
```

1. **Server (`/server`)**: A Node.js + Hono server serving consolidated monthly
   statements (`.json`, `.csv`, `.pdf`) from shared local file storage under
   `/api/statements/`, exposing on-demand consolidation trigger/status endpoints
   under `/api/consolidations`, and serving Swagger UI docs under `/api/docs`.
2. **Worker (`/worker`)**: A host-native background consumer (installed via
   `./worker/scripts/install-service.sh`) listening on `queue_pending`, claiming
   jobs via `FOR UPDATE SKIP LOCKED`, extracting text with `unpdf`, running
   extraction/classification/coaching review via the host `agy` CLI
   (`AgyCliClient`, default model `gemini-3.8-flash`), printing dashboard PDFs
   via shared `headless-browser` CDP, and atomically uploading both outputs to
   `storage-api`.
3. **Web Client (`/web-client`)**: A Vite + Lit + WebAwesome single-page
   application that visualizes monthly statements, category breakdowns, and AI
   review commentary.
4. **Bank Statement Library (`/bank-statement`)**: Shared domain types, ISO
   `YYYY-MM` year-month utilities, MCC categorization, and storage-backed
   consolidated statement helpers.
5. **Shared Library (`/lib`)**: Browser-compatible HTTP retry helpers
   (`fetchWithRetry`), shared `storage-api` client, and PostgreSQL
   `queue.messages` client.

## Shared Storage Layout (`storage-api`)

All statements live in the shared file storage service under
`STORAGE_STATEMENTS_PREFIX` (default `expense/Statements`):

```text
expense/Statements/
├── AMEX/
│   └── *.pdf
├── Barclays/
│   └── *.pdf
├── Chase/
│   └── *.pdf
├── HSBC/
│   └── *.pdf
└── Consolidated/
    ├── YYYY-MM.json
    └── YYYY-MM.pdf
```

## API Endpoints

- **Swagger UI Docs**: `https://finance.home.handy-david.dev/api/docs`
- **OpenAPI 3.1 Schema**: `https://finance.home.handy-david.dev/api/openapi.json`
- **Trigger Consolidation**: `POST /api/consolidations` (optional body
  `{"yearMonth": "2026-10"}`; omits to default to the previous calendar month)
- **Check Job Status**: `GET /api/consolidations/:id`
- **List Recent Jobs**: `GET /api/consolidations?yearMonth=YYYY-MM&limit=20`
- **Statement JSON API**:
  `https://finance.home.handy-david.dev/api/statements/2026-10.json`
- **Statement CSV API**:
  `https://finance.home.handy-david.dev/api/statements/2026-10.csv`
- **Statement PDF API**:
  `https://finance.home.handy-david.dev/api/statements/2026-10.pdf`
- **Dashboard UI**: `https://finance.home.handy-david.dev/statements/2026-10`

## Mobile Trigger (Android Tasker)

Trigger monthly statement consolidation directly inside the **Tasker** app on
Android with two choices—**Latest (Previous Month)** or **Pick Year & Month**
(automatic rolling 5-year list and zero-padded `01`–`12` months)—with immediate
queued confirmation feedback. Follow the step-by-step manual setup, verification,
and troubleshooting guide in
[docs/android-tasker-trigger.md](docs/android-tasker-trigger.md).

## Getting Started

### Prerequisites

- **Docker & Docker Compose**: Running `financial-coach-server` and
  `financial-coach-client` on the shared external `proxy-network`.
- **Shared Infrastructure Services**: `reverse-proxy` (Traefik), `database`
  (PostgreSQL 18 `homelab` DB), `storage` (`storage-api`), and
  `headless-browser` (CDP on port `9222`).
- **Authenticated Host `agy` CLI**: `/usr/bin/agy` signed in for the host user
  running `financial-coach-worker`.
- **Node.js** (LTS 26+, managed via `fnm`): For local development, the
  host-native worker service, testing, and linting.

### Running in Production

1. Start `financial-coach-server` and `financial-coach-client` via Docker
   Compose:
   ```bash
   export DATABASE_URL="postgres://homelab:<password>@postgres:5432/homelab?sslmode=disable"
   docker compose up -d --build
   ```
2. Install and enable the host-native consolidation worker `systemd` user
   service:
   ```bash
   ./worker/scripts/install-service.sh
   ```
   (Preview the unit file first with `./worker/scripts/install-service.sh --dry-run`.)

### Running Locally (Development)

Launch the Server (`:8084`), Worker (host `agy` CLI), and Web Client (`:8080`,
with `/api` proxied to `http://localhost:8084`):

```bash
export DATABASE_URL="postgres://homelab:<password>@db.home.handy-david.dev:5432/homelab?sslmode=disable"
export STORAGE_API_URL="http://127.0.0.1:8000"
export BROWSER_CDP_URL="http://127.0.0.1:9222"
bash ./scripts/start.sh
```

Worker environment overrides: `AGY_CLI_BIN` (default `agy`), `AGY_MODEL`
(default `gemini-3.8-flash`), `AGY_PROJECT` (optional), `AGY_TIMEOUT_MS`
(default `300000`).

## Development & Testing

1. **Install Dependencies**:
   ```bash
   npm install
   ```
2. **Run Tests, Lint, and Format Checks**:
   ```bash
   bash ./scripts/test.sh
   ```

## License

MIT
