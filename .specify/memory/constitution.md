<!--
Sync Impact Report:
- Version change: 1.0.0 → 1.1.0
- Bump Rationale: MINOR - Register Shared Database & Job Queue (/home/david/my-apps/database) and Shared File Storage (/home/david/my-apps/storage) from mwos v1.2.0 constitution-template.
- Modified principles:
  - II. Shared Infrastructure Helpers Reuse (added Shared Database & Job Queue `/home/david/my-apps/database` and Shared File Storage `/home/david/my-apps/storage`)
- Added sections: None
- Removed sections: None
- Follow-up TODOs: None (remove this temporary Sync Impact Report comment before committing)
-->
# financial-coach Constitution

## Core Principles

### I. Project-Scoped Specifications
All feature specifications, implementation plans, and atomic task backlogs for this project MUST
reside in the project's local `specs/` directory (`specs/<feature>/`). Keeping specifications
within each individual project repository ensures self-contained feature history, clear boundaries,
and a consistent Spec-Driven Development (`mwos`) layout across every project in `/home/david/my-apps`.

### II. Shared Infrastructure Helpers Reuse
Applications and automation workflows MUST reuse the development workspace's dedicated
infrastructure helper projects in `/home/david/my-apps` rather than provisioning duplicate local
proxies, browser binaries, cloud stacks, local LLM servers, databases/job queues, file storage servers, or agent plugins:
- **Local Reverse Proxy (`/home/david/my-apps/reverse-proxy`)**: Traefik MUST be used as the
  local reverse proxy gateway on the shared `proxy-network` Docker bridge for exposing local
  HTTPS services (`*.home.handy-david.dev`).
- **Cloud IaC (`/home/david/my-apps/gcp-playground`)**: Remote Google Cloud infrastructure MUST
  be managed declaratively via the Pulumi Python IaC stack in `gcp-playground`, enforcing
  dry-run validation (`./scripts/test.sh`) before applying changes (`./scripts/run.sh`).
- **Shared Headless Browser (`/home/david/my-apps/headless-browser`)**: Web scraping, E2E
  automation, sidecars, and interactive Antigravity `/browser` sessions MUST connect to the
  shared Dockerized Chromium service (`http://localhost:9222` or
  `https://browser.home.handy-david.dev`) rather than spawning isolated unmanaged browsers.
- **Shared Local AI (`/home/david/my-apps/local-ai`)**: Local LLM inference and OpenAI-compatible
  chat/completion workloads MUST connect to the shared containerized Ollama service
  (`https://ai.home.handy-david.dev` or `https://ai.home.handy-david.dev/v1`, hosting
  `gemma4:26b`) rather than provisioning duplicate local model servers.
- **Shared Database & Job Queue (`/home/david/my-apps/database`)**: Relational persistence and
  asynchronous job/message queuing MUST reuse the shared PostgreSQL 18 instance (`homelab`
  database at `db.home.handy-david.dev:5432` from host/LAN or `postgres:5432` on
  `proxy-network`, managed via `dbmate` migrations and inspected via CloudBeaver at
  `https://db.home.handy-david.dev`) and its native SQL job queue (`queue.messages` using
  `FOR UPDATE SKIP LOCKED` and `LISTEN/NOTIFY` on `queue_pending`) rather than provisioning
  duplicate database containers or external queue brokers.
- **Shared File Storage (`/home/david/my-apps/storage`)**: Local blob/file storage, uploads, and
  prefix-based file discovery MUST reuse the shared HTTP file storage service
  (`https://storage.home.handy-david.dev` via Traefik or `http://storage-api:8000` on
  `proxy-network`, supporting atomic `PUT /{relative_path}`, inline `GET`/`HEAD`, and
  `GET /search`) rather than ad-hoc host directories or duplicate storage servers.
- **Antigravity Plugins (`/home/david/my-apps/antigravity-plugins`)**: Shared agent skills,
  workspace rules, and Git/SDD workflows MUST be maintained in `antigravity-plugins` and
  linked into `~/.gemini/config/plugins/`.

### III. Component Isolation & Containerization
Each application or service component MUST maintain strict component isolation with independent
dependencies, configuration, and per-component `Dockerfile` definitions. Cross-boundary code
imports between distinct services or sibling projects in `/home/david/my-apps` MUST NOT occur unless
extracted into an explicitly versioned shared package. Each component `Dockerfile` MUST default
to production execution (`CMD ["./scripts/start.sh", "--prod"]`), orchestrated by a project-level
`docker-compose.yml` or `compose.yaml`.

### IV. Script-Driven Lifecycle Management
Operational tasks—including `start`, `stop`, `test`, `build`, and deployment—MUST be exposed
through standalone executable scripts in a dedicated `scripts/` directory within each project or
component rather than coupling workflows to language-specific task runners. Service startup scripts
(`scripts/start.sh`) MUST default to `--dev` mode (`MODE=${1:---dev}`) for local development
and accept `--prod` for containerized execution.

### V. Spec-Driven Approval Gate (NON-NEGOTIABLE)
All feature work MUST follow the `mwos` Spec-Driven Development workflow: requirements defined
in `specs/<feature>/spec.md`, implementation milestones in `specs/<feature>/plan.md`, and isolated
exploration/execution units in `specs/<feature>/tasks/task-[NN]_[slug].md`. Agents MUST NOT modify
application or infrastructure source files during `/speckit-implement` until the mandatory
`speckit.mwos.confirm-plan` pre-implementation hook has summarized the scoped task plan and
received explicit user approval.

### VI. Self-Managed Scripting & Dependency Isolation
When custom scripting or tooling is required beyond POSIX shell, agents and developers MUST use
the host's installed **Python** (managed via `uv`) or **Node.js** (managed via `npm`) runtimes:
- **No Unapproved Global Installs**: Agents MUST NOT install global packages (e.g., `npm install -g`,
  `pip install --user`, `uv tool install`, or system-wide package manager installs) without
  explicit prior user consent.
- **Self-Managed Project Dependencies**: Agents MAY freely initialize or update project-scoped
  dependency manifests (`pyproject.toml` / `uv.toml` with `uv`, or `package.json` with `npm`) so
  that each project or script directory self-manages its own isolated dependency environment.
- **Rationale**: Prevents host environment pollution and version conflicts across projects in
  `/home/david/my-apps` while empowering autonomous local dependency management within isolated
  project directories.

### VII. Network Request Resilience & Backoff
All outbound network requests (HTTP/REST API calls, webhooks, scraping, and external service
integrations) MUST implement automatic retry with **exponential backoff**:
- **Retry Policy**: Maximum of **8 retry attempts** with a maximum wait cap of **1 minute (60 seconds)**.
- **User-Facing Error Reporting**: If a request still fails after exhausting all 8 retry attempts,
  the application or script MUST surface a clear, descriptive error message to the user explicitly
  indicating that a network error occurred.

### VIII. Test-Driven Development (Red-Fix-Green) & Minimal Mocking (NON-NEGOTIABLE)
When generating tasks (`speckit.mwos.task` / `/speckit-tasks`) and implementing features or bugfixes
(`/speckit-implement`), work MUST follow the **Red-Fix-Green** TDD pattern:
- **Red (Failing Test First)**: Write or update automated tests that assert the target behavior and
  verify that they fail before writing production code.
- **Fix / Implement**: Write the production implementation to satisfy the failing test.
- **Green (Verified Passing)**: Execute `./scripts/test.sh` (or the component's verification suite)
  and confirm the test passes cleanly.
- **Minimal Mocking for Real Confidence**: Tests MUST avoid mocks, stubs, and synthetic fakes
  whenever possible, exercising real components, local containers/databases, and real execution
  paths so that a green test genuinely proves the feature works as expected. Mocks are permitted
  only at unavoidable external third-party boundaries.

## Shared Infrastructure & Workspace Registry

The development workspace `/home/david/my-apps` provides seven foundational shared infrastructure
projects that all individual projects integrate with:

- **Traefik Reverse Proxy (`/home/david/my-apps/reverse-proxy`)**: Homelab reverse proxy gateway
  using Traefik and Google Public CA, routing traffic across Docker containers attached to
  `proxy-network`.
- **Cloud Infrastructure (`/home/david/my-apps/gcp-playground`)**: Pulumi-based Infrastructure as
  Code managing remote GCP resources (such as serverless Cloud Run `browserless` instances and
  storage buckets) with strict gatekeeper preview scripts.
- **Shared Headless Browser (`/home/david/my-apps/headless-browser`)**: Runs a centralized
  Playwright Chromium server exposed locally on port `9222` and via Traefik at
  `https://browser.home.handy-david.dev`, automatically synchronizing
  `~/.config/google-chrome/DevToolsActivePort` via `./scripts/start.sh` to support Antigravity
  `/browser` operations.
- **Shared Local AI (`/home/david/my-apps/local-ai`)**: Containerized Ollama inference server
  hosting Google's Gemma 4 26B A4B Instruct (`gemma4:26b`), exposed over HTTPS via Traefik at
  `https://ai.home.handy-david.dev` (and OpenAI-compatible `/v1`) with persistent model weights
  stored in the `local-ai-ollama-data` Docker volume.
- **Shared Database & Job Queue (`/home/david/my-apps/database`)**: Shared PostgreSQL 18 instance
  (`homelab` DB, `db.home.handy-david.dev:5432` on host/LAN and `postgres:5432` on
  `proxy-network`) with `dbmate`-managed SQL migrations, a native SQL FIFO job/message queue
  (`queue.messages` using `FOR UPDATE SKIP LOCKED`, `LISTEN/NOTIFY` on `queue_pending`, and
  status lifecycle `PENDING` / `IN_PROGRESS` / `DONE` / `FAILED`), GCP Secret Manager
  credentials (`homelab-db-password`), and a passwordless CloudBeaver Web UI exposed via
  Traefik at `https://db.home.handy-david.dev`.
- **Shared File Storage (`/home/david/my-apps/storage`)**: Local-first FastAPI HTTP file storage
  service (`storage-api`) exposed via Traefik at `https://storage.home.handy-david.dev` (and
  `http://storage-api:8000` on `proxy-network` / `http://127.0.0.1:8000` in dev), providing
  atomic `PUT /{relative_path}` ingestion, inline `GET`/`HEAD` blob retrieval (MIME detection,
  byte ranges, CORS), prefix-based `GET /search`, Swagger/OpenAPI docs at `/docs`, and optional
  `rclone` Google Drive synchronization (`./scripts/sync-gdrive.sh`).
- **Antigravity Plugins (`/home/david/my-apps/antigravity-plugins`)**: Central repository for
  custom Antigravity plugins (`bootstrap`, `git-ops`) providing workspace rules
  (`coding-guidelines`), lifecycle hooks (`check-dev-workspace`), and operational skills.

## Development Workflow & Quality Gates

- **Cross-Component Discovery**: Before designing a new feature, agents MUST inspect this
  project's local `specs/` directory as well as the seven shared infrastructure projects in
  `/home/david/my-apps` to leverage existing routing, browser automation, cloud resources, local AI
  inference, database/job queuing, file storage, and agent plugins.
- **Component-Level Agent Guidance**: Each project and sub-component maintains an `Agents.md`
  file defining service-specific architecture, environment setup, and `scripts/` entrypoints.
  Project-level linter and formatter configurations always take precedence over general coding
  guidelines.
- **Local Dependency Self-Management**: Scripts and services requiring external libraries MUST
  declare them locally via `uv` (`pyproject.toml` / `uv.toml`) or `npm` (`package.json`) within
  the target project/component directory rather than mutating global runtime state.
- **Verification Gate**: Changes to any application or infrastructure component MUST be verified
  through its corresponding `./scripts/test.sh` or verification workflow before completion.

## Governance

This Constitution supersedes ad-hoc conventions within this project. Amendments require updating
`.specify/memory/constitution.md` via `/speckit-constitution`, documenting a Sync Impact Report,
and incrementing the semantic version:
- **MAJOR**: Removal or backward-incompatible redefinition of a core principle or shared
  infrastructure mandate.
- **MINOR**: Addition of a new core principle, shared helper component, or governance section.
- **PATCH**: Clarifications, path updates, wording refinements, or non-semantic fixes.

All specifications, implementation plans, atomic tasks, and pull requests MUST verify compliance
with these principles and consult `Agents.md` files for runtime guidance.

**Version**: 1.1.0 | **Ratified**: 2026-12-19 | **Last Amended**: 2026-12-19
