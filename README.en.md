<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mercadin-lockup-dark.svg" />
    <img src="assets/brand/mercadin-lockup-light.svg" alt="Mercadin" width="260" />
  </picture>
</p>

<p align="center">
  <strong>Open-source, local-first, cloud-agnostic POS &amp; inventory manager for neighborhood grocery stores.</strong><br />
  <sub>PDV (Ponto de Venda) e gestão de estoque open source, local-first e agnóstico de nuvem para mercadinhos e comércios de bairro.</sub>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-161614.svg" /></a>
  <img alt="Node.js 20+" src="https://img.shields.io/badge/node-%3E%3D20-161614.svg" />
  <img alt="Vue 3" src="https://img.shields.io/badge/frontend-Vue%203-161614.svg" />
  <img alt="SQLite" src="https://img.shields.io/badge/database-SQLite-161614.svg" />
</p>

<p align="center">
  <a href="README.md"><img src="assets/flags/br.svg" alt="BR" width="18" /> Português</a> · <strong><img src="assets/flags/ca.svg" alt="CA" width="18" /> English</strong>
</p>

> **Choose how to run Mercadin**
>
> - **On your computer/tablet (100% local and free):**
>   - Non-technical? → **[GET-STARTED.md](GET-STARTED.md)** *(step-by-step guide with a ready-to-paste prompt asking an AI to install it for you)*
>   - Developer? → **[Local Quickstart in 2 commands](#local-quickstart-2-commands-no-cloud-account)** (`pnpm install` + `pnpm dev`)
> - **On your own cloud / server (cloning the repo or via Docker):**
>   - **[Deploy Guides (`docs/deploy/`)](docs/deploy/README.md)** — Docker, Google Cloud Run, VPS (Caddy), Fly.io, and Railway.

---

## Local Quickstart (2 commands, no cloud account)

Prerequisites: **Node.js >= 20** and **pnpm** via Corepack (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Open the URL printed by Vite in your browser (default `http://localhost:5173`). SQLite runs locally in the browser via WebAssembly (`sql.js`) with automatic persistence in IndexedDB — no cloud account or external server required.

> **Windows PowerShell:** if the execution policy blocks `.ps1` scripts, use `corepack.cmd pnpm ...` instead of `pnpm ...`.

### Optional HTTP Backend (`apps/api`)

For setups that want file-based SQLite on disk and pluggable backups/snapshots:

```bash
pnpm dev:api
```

### Docker (optional)

```bash
docker build -t mercadin:local .
docker run --rm -p 8787:8787 -v mercadin-data:/data mercadin:local
```

Open `http://localhost:8787` (and the healthcheck at `http://localhost:8787/health`). See the full guides in [docs/deploy/](docs/deploy/README.md).

---

## Feature Catalog

| Domain | Capabilities |
| --- | --- |
| **Point of Sale (POS)** | Fast search; camera barcode scanner (`@zxing/browser`); weight-based sales with dedicated keypad; split payments (Cash with change, Pix, and Card); sales **never block** on zero or negative stock (shows a subtle warning); saved purchases; edit/void recent sales; receipt sharing; tax simulation and calculation. |
| **Products & Inventory** | SKU/EAN catalog; safe CSV import (formula-injection protection); immutable stock ledger (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`); automatic weighted average cost (WAC) with clean reset when recovering from zero/negative stock. |
| **Cash Session & Daily Summary** | Opening float; cash-out (sangria); cash-in (reforço); real-time expected balance; close session with variance calculation; daily summary dashboard. |
| **Customers & Loyalty (CRM)** | Customer directory; E.164 phone normalization with country selector; loyalty program integrated into checkout and post-sale; SMS/WhatsApp templates and dispatch. |
| **Access Control & Audit** | Opt-in authentication (`@mercadin/auth`); role-based access control (RBAC); PIN pad login; supervisor override for sensitive actions; WebAuthn support; audit log. |
| **AI Stock Entry (Human-in-the-Loop)** | Isolated layer (`@mercadin/ai`) with Gemini Flash (BYOK), Ollama support, and deterministic fuzzy matcher. Always produces drafts for mandatory human review — never writes directly to the database. |
| **Admin, Theme & Offline** | 6 theme presets (`emerald`, `blue`, `violet`, `amber`, `rose`, `slate`) + custom brand color via `brand-*` CSS vars; optional dark mode; i18n (PT/EN); 100% local-first operation. |
| **Optional HTTP Backend (`apps/api`)** | Reuses 100% of `@mercadin/core` (`better-sqlite3`), local disk SQLite by default, `/health`, structured logs, CORS/rate limiting, `zod` validation, and pluggable `SnapshotStorage` interface (local, GCS, S3/R2). |

---

## Engineering Principles

- **Integer precision:** money always in cents (`*_cents`) and quantities in thousandths (`*_milli`) — no floating point in financial or inventory math.
- **Immutable ledger:** every stock movement leaves an auditable trail.
- **Cloud-agnostic:** runs locally in 2 commands; cloud integrations are optional and pluggable.
- **Framework-independent packages:** `@mercadin/core`, `@mercadin/auth`, and `@mercadin/ai` have no dependency on Vue.
- **Secure by default:** no secrets in the repository, fail-closed admin endpoints (`API_ADMIN_TOKEN`), and CSV/HTML sanitization.

---

## Monorepo Structure

```text
mercadin/
├── apps/
│   ├── pos/                    # @mercadin/pos — Vue 3 + TypeScript + Vite + Tailwind frontend
│   └── api/                    # @mercadin/api — Optional HTTP backend (local SQLite + SnapshotStorage)
├── packages/
│   ├── core/                   # @mercadin/core — Pure domain, SQLite schema, migrations, and adapters
│   ├── auth/                   # @mercadin/auth — Opt-in auth, RBAC, WebAuthn, and audit log
│   └── ai/                     # @mercadin/ai — Gemini BYOK, Ollama, and deterministic fuzzy matcher
├── e2e/                        # Playwright E2E functional parity suite
├── assets/brand/               # Official SVG logo kit (light, dark, icon)
├── docs/
│   ├── adr/                    # Architecture Decision Records (001–006)
│   └── deploy/                 # Generic guides: Docker, Cloud Run, VPS/Fly/Railway
├── .env.example                # Environment variable reference (no secrets)
├── Dockerfile                  # Provider-agnostic multi-stage build
├── DESIGN.md                   # Visual contract and semantic tokens
├── GET-STARTED.md              # Simple guide for store owners (EN, with AI prompt)
├── COMECE-AQUI.md              # Simple guide for store owners (PT-BR, with AI prompt)
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE                     # Apache License 2.0
```

---

## Useful Commands

| Command | Description |
| --- | --- |
| `pnpm dev` | Starts the Vue 3 frontend (`@mercadin/pos`) in dev mode |
| `pnpm dev:api` | Builds and starts the optional HTTP backend (`@mercadin/api`) |
| `pnpm typecheck` | Type-checks the entire monorepo |
| `pnpm test` | Runs unit and integration tests (Vitest) |
| `pnpm test:e2e` | Runs the browser E2E suite (Playwright) |
| `pnpm build` | Builds all packages and apps for production |
| `pnpm security:scan` | Scans Git-tracked files locally for secrets |

---

## Deploy (Optional & Cloud-Agnostic)

Generic, provider-independent guides in [`docs/deploy/`](docs/deploy/README.md) *(currently in Portuguese)*:

- [Overview and options matrix](docs/deploy/README.md)
- [Docker and Docker Compose](docs/deploy/docker.md)
- [Google Cloud Run](docs/deploy/gcp-cloud-run.md)
- [VPS (Caddy), Fly.io, and Railway](docs/deploy/vps-fly-railway.md)

Environment variables are documented in [`.env.example`](.env.example).

---

## Documentation & Architecture

- [DESIGN.md](DESIGN.md) — Visual system, typography, tokens, and accessibility
- [ADR 001 — Monorepo and Local-First Architecture](docs/adr/001-monorepo-local-first.md)
- [ADR 002 — Async DbAdapter and Integer Precision](docs/adr/002-async-db-adapter-integer-precision.md)
- [ADR 003 — Immutable Stock Ledger, WAC, and Negative Stock](docs/adr/003-immutable-stock-ledger-wac-negative-stock.md)
- [ADR 004 — Isolated AI Layer (BYOK) and Mandatory Human Review](docs/adr/004-isolated-ai-byok-human-in-the-loop.md)
- [ADR 005 — Opt-In Auth, RBAC, and Audit Log](docs/adr/005-opt-in-auth-rbac-audit-log.md)

## Community & Contributing

- [GET-STARTED.md](GET-STARTED.md) — Simple guide for non-technical store owners (with AI-assisted prompt)
- [CONTRIBUTING.md](CONTRIBUTING.md) — Environment setup, conventions, and PR workflow
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — Community Code of Conduct
- [SECURITY.md](SECURITY.md) — Security policy and private vulnerability reporting

## License

Distributed under the [Apache License 2.0](LICENSE).
