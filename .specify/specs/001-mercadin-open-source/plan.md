# Implementation Plan: Mercadin Open Source

**Branch**: `feat/evolution-open-source` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)
**Spec Relacionada (Isolada)**: [002-gcp-pilot/plan.md](../002-gcp-pilot/plan.md)

## Technical Context

- **Monorepo**: `pnpm@12.29.0` workspace (`packages/*`, `apps/*`).
- **Pacotes de Domínio (Agnósticos de Framework e de Nuvem)**:
  - `@mercadin/core`: domínio SQL, migrations (até v6), ledger, WAC, fidelidade, impostos, adapters `sql.js` (web) e `better-sqlite3` (node).
  - `@mercadin/auth`: autenticação opt-in, RBAC, audit log, WebAuthn.
  - `@mercadin/ai`: Gemini (server proxy + BYOK), Ollama, matcher fuzzy determinístico.
- **Frontend Alvo (Fase 3.5)**: **Vue 3** (`<script setup>`, TypeScript, Vite 6, Tailwind CSS 3, Pinia ou composables leves, `vue-router` se necessário).
- **Backend Opcional (Fase 4)**: `apps/api` (Node.js >= 20, TypeScript, `@mercadin/core` via `better-sqlite3`), SQLite em arquivo local por padrão + interface plugável `SnapshotStorage` (`LocalDiskStorage`, adapters opcionais para GCS / S3 / R2).
- **Testes**: Vitest (unitário/integração) + **Playwright** (E2E garantindo paridade React -> Vue 3).
- **Triagem / MCP (Fase 7.3)**: `packages/mcp-triage` expondo ferramentas MCP de leitura de issues/PRs, registro de parecer e verificação de aprovação explícita.

## Target Repository Structure

```text
mercadin/
├── .github/
│   ├── ISSUE_TEMPLATE/         # Fase 5 (bug, feature request)
│   ├── PULL_REQUEST_TEMPLATE.md# Fase 5
│   └── workflows/              # Fase 4 (ci.yml, docker/release)
├── .specify/
│   ├── memory/constitution.md
│   └── specs/
│       ├── 001-mercadin-open-source/   # Produto agnóstico de nuvem
│       └── 002-gcp-pilot/              # Piloto isolado no GCP
├── apps/
│   ├── pos/                    # Frontend (React atual -> migrado para Vue 3 na Fase 3.5)
│   └── api/                    # Backend HTTP opcional e agnóstico de nuvem (Fase 4)
├── packages/
│   ├── core/                   # 100% reutilizado
│   ├── ai/                     # Proxy server + BYOK + Ollama (Fase 7.1)
│   ├── auth/                   # 100% reutilizado
│   └── mcp-triage/             # Servidor MCP de triagem (Fase 7.3)
├── docs/
│   ├── adr/                    # ADRs arquiteturais
│   ├── deploy/                 # Guias genéricos: docker.md, gcp-cloud-run.md, vps.md
│   ├── inventory-mvp-v0.1.md   # Fase 1
│   └── skills-workflow.md      # Fase 2
├── .env.example                # Fase 4
├── CODE_OF_CONDUCT.md          # Fase 5
├── CONTRIBUTING.md             # Fase 5
├── DESIGN.md                   # Fase 3
├── Dockerfile                  # Fase 4 (genérico, agnóstico de provedor)
├── LICENSE                     # Apache-2.0
├── README.md                   # Fase 5
└── SECURITY.md                 # Fase 5
```

## Phase Breakdown & Gates

| Fase | Objetivo | Gate / Validação | Confirmação Exigida |
| --- | --- | --- | --- |
| **1** | Backup (`backup/mvp-v0.1`, `v0.1.0-mvp`), branch `feat/evolution-open-source`, inventário + Spec-Kit | `git branch -v`, baseline `typecheck/test/build` | Revisão do Spec-Kit antes da Fase 2 |
| **2** | Skills: Spec-Kit, Ponytail, Impeccable, `logo-design-skill`, Playwright, Graphify/Archify | `docs/skills-workflow.md` + ferramentas operacionais | Revisão do fluxo antes da Fase 3 |
| **3** | Logo SVG (claro/escuro, ícone, favicon), tokens semânticos, tipografia e dark mode opcional | Revisão visual + contrastes WCAG AA | Aprovação visual da marca |
| **3.5** | Migração do frontend para **Vue 3** com suíte Playwright E2E de contrato | 100% dos testes E2E + Vitest + `typecheck` + `build` verdes | Revisão antes de aposentar código React |
| **4** | `.env.example`, `apps/api` agnóstico + `SnapshotStorage`, rate limit, scan de segredos, CI/CD | Pipeline CI verde (unit, E2E, build, segurança) | Antes de ativar secrets/deploys |
| **5** | Open Source (Apache-2.0, README 2 comandos, CONTRIBUTING, CoC, SECURITY, templates, `docs/deploy/`) | Revisão de links, quickstart limpo e zero segredos | Antes de tornar repo público |
| **7** | Proxy Gemini (free tier + BYOK/Ollama), Feature Requests -> GitHub Issues, MCP `mcp-triage` | Testes com mocks + teste local do servidor MCP | Antes de ativar PAT/GitHub App |

## Strategy for Vue 3 Migration (Zero Regressão)
1. **Rede de segurança primeiro:** escrever testes Playwright E2E contra o MVP React atual cobrindo os fluxos críticos das 7 áreas do Catálogo de Features.
2. **Modularização por domínio:** criar composables finos sobre `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` (nenhuma lógica SQL ou cálculo monetário dentro de `.vue`).
3. **Migração incremental:** implementar telas em Vue 3 (ex.: `apps/pos-vue` ou branch dedicada antes da troca em `apps/pos`) aplicando logo, tokens e code-splitting por rota.
4. **Cutover validado:** somente após a mesma suíte Playwright passar 100% no Vue 3, substituir o frontend principal. O React original segue preservado em `backup/mvp-v0.1` e `v0.1.0-mvp`.
