# Implementation Plan: Evolução Open Source e Piloto em Nuvem (GCP)

**Branch**: `feat/evolution-open-source` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

## Technical Context

- **Monorepo atual**: `pnpm@12.29.0` workspace com `apps/pos` (`@mercadin/pos`), `packages/core` (`@mercadin/core`), `packages/ai` (`@mercadin/ai`), `packages/auth` (`@mercadin/auth`).
- **Frontend**: React 19, Vite 6, Tailwind CSS 3, TypeScript 5.x, `lucide-react`, `@zxing/browser` / `@zxing/library`.
- **Domínio / Dados**: `@mercadin/core` com `DbAdapter` assíncrono (`sql.js` + IndexedDB no browser; `better-sqlite3` no Node).
- **Novo Backend (Fase 6)**: `apps/api` (Node.js >= 20, TypeScript, `@mercadin/core` via `better-sqlite3`), empacotado em container para **Google Cloud Run** (`max-instances=1` no piloto) com snapshots do SQLite em **Google Cloud Storage (GCS)**.
- **IA (Fase 7.1)**: `@mercadin/ai` estendido com cliente para proxy do servidor (`apps/api`) usando **Google Gemini API** (Flash-Lite / Flash) + fallback BYOK.
- **Triagem / MCP (Fase 7.3)**: pacote/serviço dedicado (ex.: `packages/mcp-triage` ou `tools/mcp-triage`) expondo ferramentas MCP de leitura de issues/PRs, registro de parecer e verificação de aprovação explícita (`approved-for-agents`).

## Target Repository Structure (Evolução Incremental)

```text
mercadin/
├── .github/
│   ├── ISSUE_TEMPLATE/         # Fase 5 (bug, feature request)
│   ├── PULL_REQUEST_TEMPLATE.md# Fase 5
│   └── workflows/              # Fase 4 (ci.yml, cd-staging.yml, cd-prod.yml)
├── .specify/                   # Spec-Kit (Constituição, specs, planos, tasks)
├── apps/
│   ├── pos/                    # Frontend React + Vite + Tailwind (Fases 3, 6, 7.2)
│   └── api/                    # Backend Cloud Run + SQLite + GCS sync (Fases 4, 6, 7.1, 7.2)
├── packages/
│   ├── core/                   # Domínio SQL, migrations, adapters (mantido 100%)
│   ├── ai/                     # Gemini server proxy + BYOK fallback (Fase 7.1)
│   ├── auth/                   # Auth/RBAC/WebAuthn
│   └── mcp-triage/             # Servidor MCP de triagem e delegação (Fase 7.3)
├── docs/
│   ├── adr/                    # ADRs existentes + novos ADRs (GCP SQLite/GCS, MCP)
│   ├── inventory-mvp-v0.1.md   # Fase 1
│   ├── skills-workflow.md      # Fase 2
│   └── gcp-pilot-checklist.md  # Fase 6
├── .env.example                # Fase 4
├── CODE_OF_CONDUCT.md          # Fase 5
├── CONTRIBUTING.md             # Fase 5
├── DESIGN.md                   # Fase 3 (evoluído)
├── LICENSE                     # Apache-2.0 (mantida)
├── README.md                   # Fase 5 (atualizado)
└── SECURITY.md                 # Fase 5
```

## Phase Breakdown & Gates

| Fase | Objetivo Principal | Gate / Validação | Confirmação Exigida |
| --- | --- | --- | --- |
| **1** | Backup (`backup/mvp-v0.1`, `v0.1.0-mvp`), branch `feat/evolution-open-source`, inventário + Spec-Kit | `git branch -vv`, `git tag -l`, baseline `typecheck/test/build` | Revisão do Spec-Kit antes da Fase 2 |
| **2** | Integrar Spec-Kit, Ponytail, Impeccable, logo-design-skill, Playwright e Graphify/Archify | `docs/skills-workflow.md` + validação de instalação/uso | Revisão do fluxo de skills antes da Fase 3 |
| **3** | Logo SVG (claro/escuro, ícone, favicon), tokens semânticos, tipografia e dark mode opcional | `pnpm -r typecheck`, `build`, inspeção visual das telas | Aprovação visual do logo e tokens |
| **4** | `.env.example`, rate limit, hardening, scan de segredos e GitHub Actions CI/CD | Pipeline CI verde (typecheck, vitest, playwright, build, scan) | Antes de ativar secrets/deploys reais no GitHub |
| **5** | Documentação Open Source (Apache-2.0, README, CONTRIBUTING, CoC, SECURITY, templates) | Revisão de links e checagem de ausência de segredos | Antes de tornar o repo público |
| **6** | `apps/api` no Cloud Run (`max-instances=1`) + SQLite/GCS snapshots, seed, `/health`, checklist | Testes locais + container build + checklist de piloto | Antes de criar recursos pagos no GCP |
| **7** | Proxy Gemini no servidor (free tier + BYOK), Feature Requests -> GitHub Issues, servidor MCP de triagem | Testes de endpoint com mock + teste do servidor MCP local | Antes de habilitar PAT/GitHub App e disparo automático |

## Risk Mitigations

- **Consistência SQLite no Cloud Run**: fixar `max-instances=1` no piloto, usar shutdown gracioso (`SIGTERM`) para flush e upload de snapshot ao GCS, além de snapshots periódicos e antes de migrations.
- **Custo no GCP**: usar Cloud Run scale-to-zero, bucket GCS padrão na mesma região com política de lifecycle para snapshots antigos e Gemini API no tier gratuito com rate limiting rígido.
- **Segurança de Feature Requests**: rate limit por IP/sessão, sanitização de conteúdo, limite de tamanho, labels fixas e zero exposição do token GitHub no frontend.
- **Regressão no MVP**: nunca alterar `main`; manter `backup/mvp-v0.1` e `v0.1.0-mvp`; validar `typecheck/test/build` ao final de cada fase.
