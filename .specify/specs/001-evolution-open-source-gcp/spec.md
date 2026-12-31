# Feature Specification: Evolução Open Source e Piloto em Nuvem (GCP)

**Feature Branch**: `feat/evolution-open-source`
**Created**: 2026-12-31
**Status**: Draft (aguardando revisão do mantenedor antes da Fase 2)
**Backup de Referência**: branch `backup/mvp-v0.1`, tag `v0.1.0-mvp` (`4002b99`)

## Contexto e Objetivo

Evoluir o **Mercadin** (hoje um PDV e gestor de estoque 100% local-first) de forma segura, incremental e documentada em 7 fases, preparando-o para:
1. **Lançamento open source** sob licença **Apache-2.0**.
2. **Piloto real em nuvem no Google Cloud (GCP)** no mercadinho do colega, com custo mínimo/gratuito.
3. **Camada de IA de baixo custo no servidor**, **Feature Requests in-app -> GitHub Issues** e **Agente de Triagem e Delegação via MCP no Antigravity**.

## Decisões Arquiteturais Alinhadas (`/grill-me`)

| Tema | Decisão Aprovada |
| --- | --- |
| **Arquitetura GCP (Fase 6)** | Backend centralizado (`apps/api`) no **Cloud Run** (`max-instances=1` no piloto) + **SQLite** reaproveitando `@mercadin/core` (`better-sqlite3`) com persistência e snapshots versionados no **Google Cloud Storage (GCS)**. |
| **Identidade Visual (Fase 3)** | Evoluir o `DESIGN.md` atual (Warm Paper `#F6F5F1`, Charcoal `#161614`, `DM Sans` + `JetBrains Mono` com `tabular-nums`), criando logotipo SVG (claro/escuro, ícone e favicon), tokens semânticos formais e suporte opcional a dark mode. |
| **IA no Servidor (Fase 7.1)** | **Google Gemini API** (tier gratuito / Gemini 2.5 Flash-Lite ou Flash) via proxy no Cloud Run com rate limiting por sessão/IP + fallback **BYOK** preservado para self-hosters. |
| **Triagem e Delegação MCP (Fase 7.2–7.3)** | Modelo híbrido GitHub + servidor MCP dedicado do Mercadin no Antigravity, com aprovação explícita (`approved-for-agents` no GitHub ou confirmação no Antigravity) antes de delegar a um grupo de agentes. |
| **Licença Open Source (Fase 5)** | Manter **Apache-2.0** (já configurada em `LICENSE` e `package.json`). |
| **Skills Complementares (Fase 2)** | Obrigatórias: **Spec-Kit**, **Ponytail**, **Impeccable**, **logo-design-skill**. Complementares aprovadas: **Playwright** (E2E) + **Graphify ou Archify** (mapa de arquitetura do monorepo). **Tasteskill** fora de escopo por ora. |
| **Cadência de Execução** | Executar Fase 1 + inicialização do Spec-Kit agora e pausar para revisão antes da Fase 2. |

## Escopo por Fase (User Stories & Requisitos)

### Fase 1 — Backup do MVP Atual e Inventário
- Preservar o commit `4002b99` na branch `backup/mvp-v0.1` e na tag anotada `v0.1.0-mvp`.
- Criar e operar exclusivamente na branch `feat/evolution-open-source` (nunca alterar `main`).
- Produzir `docs/inventory-mvp-v0.1.md` com stack, pacotes, banco, variáveis de ambiente, deploy atual, comandos e resultado do baseline (`typecheck`, `test`, `build`).

### Fase 2 — Skills e Ferramentas de Evolução
- Inventariar skills já disponíveis no ambiente.
- Integrar/instalar as 4 obrigatórias: **Spec-Kit** (já inicializado em `.specify/`), **Ponytail**, **Impeccable** e **logo-design-skill**.
- Integrar as complementares aprovadas: **Playwright** (testes E2E dos fluxos de caixa/estoque) e **Graphify ou Archify** (selecionar a mais adequada ao monorepo TypeScript para mapa de arquitetura). Deixar **Tasteskill** de fora.
- Documentar em `docs/skills-workflow.md` o papel de cada skill no fluxo do projeto.

### Fase 3 — Identidade Visual (Logo, Tipografia e Tokens)
- Com apoio de **logo-design-skill** e **Impeccable**, propor e implementar:
  - Logotipo SVG limpo e escalável (variante claro, variante escuro, ícone quadrado e favicon).
  - Sistema tipográfico consolidado (`DM Sans` para UI/títulos e `JetBrains Mono` com `tabular-nums` para preços/caixa/estoque/EAN).
  - Tokens semânticos formais (cores, espaçamentos, bordas, contrastes WCAG AA) e suporte opcional a dark mode respeitando os 6 presets de marca existentes.
- Aplicar a identidade nas telas principais (`PosScreen`, `ProductsStockScreen`, `CashSessionScreen`, `DailySummaryScreen`, `AdminScreen`, `LoginScreen`) sem quebrar nenhum fluxo do MVP.

### Fase 4 — Qualidade, Segurança e CI/CD
- Auditar e proteger o código:
  - `.env.example` completo e documentado (sem segredos reais).
  - Rate limiting nos endpoints críticos do backend (login, proxy de IA, criação de Feature Requests).
  - Revisão básica de segurança (headers HTTP, validação de entrada com `zod`, sanitização CSV/HTML, CORS restrito, proteção contra CSRF/injection).
  - Varredura automatizada contra vazamento de segredos.
- Configurar GitHub Actions em `.github/workflows/`:
  - **CI:** install (`pnpm`), typecheck/lint, testes unitários (`vitest`), testes E2E (`playwright`), build de produção e checagem de segurança/segredos.
  - **CD:** deploy controlado de preview/staging para testes e deploy protegido para produção (com approval gate).

### Fase 5 — Preparação para Lançamento Open Source
- Manter `LICENSE` (**Apache-2.0**).
- Atualizar `README.md` com visão do produto, badges, arquitetura, quickstart (local-first e cloud/self-host), screenshots/logo e links de documentação.
- Criar `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`.
- Criar templates em `.github/ISSUE_TEMPLATE/` (bug report, feature request) e `.github/PULL_REQUEST_TEMPLATE.md`.
- Não alterar a visibilidade pública do repositório sem confirmação explícita do mantenedor.

### Fase 6 — Nuvem no Google Cloud (Piloto no Mercadinho do Colega)
- Projetar e implementar `apps/api` no **Google Cloud Run** (`max-instances=1` no piloto para consistência do SQLite e custo mínimo/gratuito).
- Reaproveitar 100% do `@mercadin/core` (`better-sqlite3`) no servidor com camada de persistência e snapshots versionados + estratégia de backup/rollback no **Google Cloud Storage (GCS)**.
- Separar configurações de ambiente (`dev`, `staging`, `prod`).
- Criar script de seed de demonstração (produtos, estoque, caixa exemplo) e endpoint de healthcheck (`/health`) com logs estruturados.
- Preparar `Dockerfile`, instruções de deploy reproduzíveis (pedir confirmação explícita antes de criar recursos pagos no GCP) e checklist de onboarding e testes de campo (produtos, estoque, caixa/vendas e reporte de bugs).

### Fase 7 — IA de Baixo Custo, Feature Requests e Triagem Autônoma (MCP)
- **7.1 IA no servidor (baixo custo/gratuita):** proxy no Cloud Run para **Google Gemini API** (tier gratuito / Gemini 2.5 Flash-Lite ou Flash) com rate limiting por sessão/IP, mantendo **BYOK** como fallback para self-hosters. Revisão humana obrigatória preservada.
- **7.2 Feature Requests in-app:** formulário integrado no app/site -> endpoint sanitizado e com rate limit no Cloud Run -> criação de issue em `kamuitonin/mercadin` com labels (`feature-request`, `triage:pending`) usando fine-grained PAT / GitHub App no servidor.
- **7.3 Agente de Triagem e Delegação (MCP):** servidor MCP dedicado do Mercadin integrado ao Antigravity + fluxo de triagem que lê novas feature requests e PRs, avalia viabilidade técnica e valor de produto, gera parecer estruturado e solicita aprovação explícita (`approved-for-agents` no GitHub ou confirmação no Antigravity) antes de delegar a um grupo de agentes dentro do Antigravity.

## Critérios Globais de Aceitação
- `main` permanece intacta em `4002b99` durante toda a execução; backup verificável via `backup/mvp-v0.1` e `v0.1.0-mvp`.
- Zero credenciais ou tokens reais commitados no repositório.
- `typecheck`, `test` e `build` passam ao final de cada fase que altera código.
- Nenhum recurso pago no GCP ou exposição pública do repositório ocorre sem aprovação explícita.
