# Inventário Técnico — Mercadin MVP (`v0.1.0-mvp`)

**Data**: 2026-12-31
**Commit de Referência**: `4002b99` (`backup/mvp-v0.1`, tag `v0.1.0-mvp`)
**Branch de Trabalho**: `feat/evolution-open-source`
**Licença**: Apache License 2.0 (`LICENSE` e `package.json`)

---

## 1. Ambiente e Gerenciador de Pacotes

| Item | Versão / Detalhe |
| --- | --- |
| **Runtime Node.js** | `v24.19.0` (requisito documentado: `>= 20`) |
| **Gerenciador de Pacotes** | `pnpm@12.29.0` (via Corepack) |
| **Workspace** | `pnpm-workspace.yaml` (`packages/*`, `apps/*`) |
| **Builds Nativos Permitidos** | `better-sqlite3`, `esbuild` |
| **TypeScript Base** | `tsconfig.base.json` (`strict: true`, `target: ES2022`, `module: ESNext`) |
| **Ferramentas CLI no Ambiente** | `specify.exe` (Spec-Kit), `gh.cmd` (GitHub CLI); `gcloud` ainda não instalado no PATH |

> **Nota Windows PowerShell:** quando o shim `pnpm` não estiver no `PATH`, usar `corepack.cmd pnpm -r <script>` para evitar que scripts raiz chamem `pnpm` diretamente.

---

## 2. Estrutura do Monorepo

| Pacote | Caminho | Descrição e Principais Dependências |
| --- | --- | --- |
| **`@mercadin/pos`** | `apps/pos` | Interface PDV React 19 + Vite 6 + Tailwind CSS 3.4, `lucide-react@^0.469.0`, `@zxing/browser@^0.2.1`, `@zxing/library@^0.23.0`, `sql.js@^1.12.0`. |
| **`@mercadin/core`** | `packages/core` | Domínio puro, schema SQLite, migrations (até v6), ledger de estoque, fidelidade, impostos e adapters (`./node` via `better-sqlite3@^12.9.0`, `./web` via `sql.js@^1.13.0`). |
| **`@mercadin/ai`** | `packages/ai` | Cliente Gemini Flash BYOK + cliente Ollama + matcher fuzzy determinístico, validação com `zod@^3.24.0`. |
| **`@mercadin/auth`** | `packages/auth` | Autenticação opt-in, RBAC, audit log e suporte WebAuthn (`./webauthn`). |

---

## 3. Banco de Dados e Persistência Atual

- **Browser (Local-First):** SQLite via WebAssembly (`sql.js`) com cópia automática de `sql-wasm.wasm` para `apps/pos/public/` no Vite, persistido em IndexedDB.
- **Node.js (Testes / Futuro Backend):** `better-sqlite3` através do entrypoint `@mercadin/core/node`.
- **Regras de Dados:** valores monetários em centavos (`*_cents`), quantidades em milésimos (`*_milli`), ledger de estoque imutável.

---

## 4. Variáveis de Ambiente e Segredos Identificados

Nenhum arquivo `.env` ou segredo real foi encontrado no código rastreado. Variáveis/bindings identificados atualmente:

| Nome | Local | Propósito |
| --- | --- | --- |
| `ACCESS_CODE` | `apps/pos/worker/index.mjs` | Segredo do Cloudflare Worker gate usado para proteger deploys de teste com cookie HMAC-SHA256. |
| `ASSETS` | `apps/pos/worker/index.mjs` | Binding de assets estáticos do Cloudflare Worker. |
| *(Chave Gemini BYOK)* | Browser `localStorage` (`@mercadin/ai`) | Chave própria opcional informada pelo usuário em runtime (nunca enviada ao repositório). |

---

## 5. Deploy e Infraestrutura Atual

- **Cloudflare Worker Gate:** `apps/pos/worker/index.mjs` protege o frontend estático com página de código de acesso e cookie `HttpOnly; Secure; SameSite=Lax` (30 dias).
- **Build Standalone:** script `apps/pos/scripts/build-standalone.mjs` gera versão HTML única (`mercadin.html` / `dist-standalone/`).
- **Ausente no MVP atual:** backend HTTP centralizado (`apps/api`), `.env.example`, GitHub Actions (`.github/workflows/`), Dockerfile e pipeline Playwright E2E.

---

## 6. Comandos Disponíveis

| Comando | Ação |
| --- | --- |
| `pnpm dev` | Inicia o dev server Vite do `@mercadin/pos` (porta `5173`) |
| `pnpm typecheck` | Executa `tsc --noEmit` em todos os pacotes |
| `pnpm test` | Executa testes Vitest em `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` |
| `pnpm build` | Compila TypeScript dos pacotes e gera build Vite do `@mercadin/pos` |
| `pnpm --filter @mercadin/pos build:standalone` | Gera build standalone HTML único |

---

## 7. Resultado do Baseline Verificado (`feat/evolution-open-source` @ `4002b99`)

Executado via `corepack.cmd pnpm -r typecheck`, `test` e `build`:

- **`typecheck`:** PASSOU (4/4 projetos: `core`, `ai`, `auth`, `pos`).
- **`test`:** PASSOU (**15 arquivos, 104 testes passaram**):
  - `@mercadin/core`: 9 arquivos, **67 passed** (Vitest v3.2.7)
  - `@mercadin/auth`: 2 arquivos, **20 passed** (Vitest v3.2.7)
  - `@mercadin/ai`: 4 arquivos, **17 passed** (Vitest v2.1.9)
- **`build`:** PASSOU (4/4 projetos; `apps/pos/dist/assets/index-DFzYz7Si.js`: `1,475.85 kB │ gzip: 373.37 kB`).
  - *Aviso não bloqueante:* bundle principal > 500 kB (avaliar code-splitting nas próximas fases).
