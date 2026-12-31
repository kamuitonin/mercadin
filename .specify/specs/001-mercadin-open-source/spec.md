# Feature Specification: Mercadin Open Source (Produto Agnóstico de Nuvem)

**Feature Branch**: `feat/evolution-open-source`
**Created**: 2026-12-31
**Status**: Draft (aguardando revisão do mantenedor antes da Fase 2)
**Backup de Referência**: branch `backup/mvp-v0.1`, tag `v0.1.0-mvp` (`4002b99`)
**Spec de Piloto Separada**: ver [002-gcp-pilot](../002-gcp-pilot/spec.md)

## Visão do Produto

O **Mercadin** é um PDV (Ponto de Venda) e gestor de estoque **open source** (Apache-2.0), **agnóstico de nuvem** e feito para mercadinhos e comércios de bairro.
- Qualquer pessoa que clonar o repositório deve conseguir rodar localmente em **poucos comandos** (`pnpm install` + `pnpm dev`), sem precisar de conta em nenhum provedor de nuvem.
- Para quem quiser hospedar na nuvem, o repositório fornece um **backend HTTP opcional e plugável (`apps/api`)** e **guias genéricos de deploy** (`docs/deploy/`: Docker, Google Cloud Run, VPS/Fly/Railway).

---

## Catálogo de Features do Mercadin

### A. Features Já Desenvolvidas no MVP (`v0.1.0-mvp`) — Paridade Obrigatória

| Domínio | Features Existentes |
| --- | --- |
| **1. Frente de Caixa (PDV)** | Busca rápida; scanner de código de barras via câmera (`@zxing/browser`, `@zxing/library`); venda por peso com teclado dedicado (`WeightKeypadModal`); pagamento misto (Dinheiro com cálculo de troco, Pix e Cartão); venda nunca bloqueia com estoque zerado ou negativo (exibe aviso discreto); compras salvas (`SavedPurchaseModal`); edição e estorno de vendas recentes (`RecentSalesDrawer`, `EditSaleModal`); envio/compartilhamento de recibo (`SendSaleModal`); simulação (`SimulationModal`); cálculo de impostos (v6). |
| **2. Produtos e Estoque** | Cadastro completo com SKU/EAN; importação CSV segura (com proteção contra formula injection); ledger de estoque imutável (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`); cálculo automático de custo médio ponderado (WAC) com reset limpo ao sair de estoque zerado/negativo. |
| **3. Sessão de Caixa e Resumo Diário** | Abertura com troco inicial; sangria; reforço; cálculo de saldo esperado em tempo real; fechamento com apuração de diferença; painel de resumo diário (`DailySummaryScreen`). |
| **4. Clientes e Fidelidade (CRM)** | Cadastro de clientes (`CustomersScreen`); normalização de telefone em formato E.164 com seletor configurável de país (`PhoneCountryInput`); cartão fidelidade integrado ao checkout e pós-venda (`LoyaltyCheckoutPanel`, `PostSaleLoyaltyModal`, `LoyaltyAdminSection`); templates de mensagem e disparo SMS/WhatsApp (`loyaltyDispatch.ts`). |
| **5. Controle de Acesso e Auditoria** | Autenticação opt-in (`@mercadin/auth`); RBAC por perfil; login com PIN pad (`PinPad`, `LoginScreen`); aprovação de supervisor para ações sensíveis (`SupervisorOverrideModal`); suporte a WebAuthn (`@mercadin/auth/webauthn`); audit log. |
| **6. Entrada por IA (Human-in-the-Loop)** | Camada isolada em `@mercadin/ai` com Gemini Flash (BYOK via header), suporte a Ollama e matcher fuzzy determinístico; sempre retorna rascunho para revisão humana obrigatória — nunca escreve diretamente no banco. |
| **7. Administração, Tema e Offline** | 6 presets de tema (`emerald`, `blue`, `violet`, `amber`, `rose`, `slate`) + cor customizada via CSS vars `brand-*`; i18n (`i18n.ts`, `authI18n.ts`); operação 100% local-first (`sql.js` + IndexedDB); build standalone em HTML único (`mercadin.html`). |

### B. Novas Features da Evolução Open Source

- **Identidade Visual Própria:** logotipo SVG escalável (claro/escuro, ícone e favicon), tokens semânticos formais, hierarquia tipográfica consolidada e suporte opcional a dark mode.
- **Migração para Vue 3:** frontend oficial migrado de React 19 para **Vue 3** (`<script setup>`, TypeScript, Vite, Tailwind CSS), modularizando as telas grandes e garantindo 100% de paridade funcional via suíte **Playwright E2E**.
- **Backend HTTP Opcional e Agnóstico de Nuvem (`apps/api`):** reaproveita 100% do `@mercadin/core` (`better-sqlite3`), usa SQLite em disco local por padrão e expõe interface plugável `SnapshotStorage` (disco local, GCS, S3/R2) para backups/snapshots opcionais.
- **IA de Baixo Custo no Servidor + Fallback BYOK:** proxy opcional em `apps/api` para Google Gemini API (tier gratuito / Flash-Lite ou Flash) com rate limiting, mantendo BYOK e Ollama funcionando para self-hosters.
- **Sistema de Feature Requests in-app -> GitHub Issues:** formulário dentro do app/site que envia sugestões para endpoint sanitizado e com rate limit, criando issues no GitHub com labels (`feature-request`, `triage:pending`).
- **Agente de Triagem e Delegação (MCP):** servidor MCP dedicado (`packages/mcp-triage`) que lê novas feature requests e PRs, avalia viabilidade e valor, gera parecer estruturado e aguarda aprovação explícita (`approved-for-agents` ou confirmação no Antigravity) antes de delegar aos agentes.
- **Experiência Open Source Completa:** licença Apache-2.0, `README.md` com quickstart local em 2 comandos, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, templates de issue/PR, CI/CD e guias genéricos em `docs/deploy/`.

---

## Fases do Produto Open Source

### Fase 1 — Backup do MVP Atual e Inventário *(Concluída)*
- Branch `backup/mvp-v0.1` e tag anotada `v0.1.0-mvp` em `4002b99`.
- Branch de trabalho `feat/evolution-open-source` (nunca alterar `main`).
- Inventário técnico e baseline validados em `docs/inventory-mvp-v0.1.md` (104/104 testes).

### Fase 2 — Skills e Ferramentas de Evolução
- Inventariar skills já disponíveis no ambiente.
- Integrar/instalar as 4 obrigatórias: **Spec-Kit** (já inicializado), **Ponytail**, **Impeccable** e **logo-design-skill**.
- Integrar as complementares aprovadas: **Playwright** (E2E) e **Graphify ou Archify** (mapa de arquitetura do monorepo). **Tasteskill** fora de escopo por ora.
- Documentar o papel de cada skill em `docs/skills-workflow.md`.

### Fase 3 — Identidade Visual (Logo, Tipografia e Tokens)
- Evoluir `DESIGN.md` mantendo a estética Warm Paper (`#F6F5F1`) + Charcoal (`#161614`) + `DM Sans` + `JetBrains Mono` (`tabular-nums`).
- Criar logotipo SVG limpo e escalável (claro, escuro, ícone quadrado e favicon).
- Formalizar tokens semânticos (cores, espaçamentos, bordas, contrastes WCAG AA) e suporte opcional a dark mode compatível com os 6 presets `brand-*`.

### Fase 3.5 — Migração do Frontend para Vue 3 + Paridade E2E
- Antes de migrar, criar a **suíte E2E de contrato com Playwright** cobrindo os fluxos críticos do MVP atual (PDV, peso, pagamento misto, produtos/estoque, sessão de caixa, clientes/fidelidade, login/PIN, IA).
- Criar o novo frontend em **Vue 3** (`<script setup>`, TypeScript, Vite, Tailwind CSS), consumindo os pacotes puros `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` sem duplicar regra de negócio.
- Aplicar a nova identidade visual (Fase 3) e decompor telas monolíticas (ex.: `AccessControlScreen`, `ProductsStockScreen`, `PosScreen`, `CustomersScreen`) em componentes/composables menores com code-splitting.
- Validar 100% dos testes E2E no frontend Vue 3 antes de aposentar a implementação React (que permanecerá sempre recuperável em `backup/mvp-v0.1` / `v0.1.0-mvp`).

### Fase 4 — Qualidade, Segurança, Backend Agnóstico e CI/CD
- Criar `.env.example` completo e documentado (sem segredos reais).
- Estruturar `apps/api` opcional e agnóstico de nuvem (SQLite local por padrão + interface `SnapshotStorage` plugável + `/health` + logs estruturados + rate limiting nos endpoints críticos).
- Auditoria básica de segurança (headers HTTP, validação `zod`, sanitização CSV/HTML, CORS restrito) e varredura contra vazamento de segredos.
- Configurar GitHub Actions em `.github/workflows/`:
  - **CI:** install (`pnpm`), typecheck/lint, testes unitários (`vitest`), E2E (`playwright`), build de produção e checagem de segurança/segredos.
  - **CD:** build/publicação de imagem Docker e pipeline controlado de staging/produção.

### Fase 5 — Preparação para Lançamento Open Source
- Manter `LICENSE` (**Apache-2.0**).
- Atualizar `README.md` com logo, catálogo de features, quickstart local em 2 comandos e links para `docs/deploy/`.
- Criar `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/` (bug, feature request) e `.github/PULL_REQUEST_TEMPLATE.md`.
- Criar guias genéricos e independentes de cliente em `docs/deploy/` (Docker local/VPS, Google Cloud Run, Fly.io/Railway).
- Pedir confirmação explícita antes de alterar a visibilidade pública do repositório.

### Fase 7 — IA de Baixo Custo, Feature Requests e Triagem Autônoma (MCP)
- **7.1 IA no servidor (baixo custo/gratuita):** proxy opcional em `apps/api` para Google Gemini API (tier gratuito / Gemini 2.5 Flash-Lite ou Flash) com rate limiting + fallback **BYOK** e **Ollama** preservados.
- **7.2 Feature Requests in-app:** formulário no app/site -> endpoint sanitizado com rate limit -> GitHub Issue (`feature-request`, `triage:pending`) via fine-grained PAT / GitHub App no servidor.
- **7.3 Agente de Triagem e Delegação (MCP):** servidor MCP dedicado (`packages/mcp-triage`) no Antigravity que lê novas issues/PRs, avalia viabilidade/valor, gera parecer estruturado e aguarda aprovação explícita (`approved-for-agents` ou confirmação no Antigravity) antes de delegar a um grupo de agentes.

## Critérios Globais de Aceitação
- `main` permanece intacta em `4002b99`; backup verificável em `backup/mvp-v0.1` e `v0.1.0-mvp`.
- Clone local roda em poucos comandos (`pnpm install` + `pnpm dev`) sem conta em nuvem.
- Nenhuma referência específica a dados, domínio ou credenciais do piloto entra no core open source.
- Paridade de 100% do Catálogo de Features validada por testes automatizados (`vitest` + `playwright`) após migração para Vue 3.
- Zero credenciais ou tokens reais commitados.
