# Tasks Checklist: Mercadin Open Source

**Branch**: `feat/evolution-open-source` | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

## Fase 1 — Backup do MVP Atual & Spec-Kit
- [x] T001 Verificar estado do repositório (`git status`, branches, histórico, tags)
- [x] T002 Criar branch `backup/mvp-v0.1` e tag anotada `v0.1.0-mvp`
- [x] T003 Criar e trocar para branch de trabalho `feat/evolution-open-source`
- [x] T004 Levantar stack, pacotes, banco, variáveis de ambiente e comandos
- [x] T005 Registrar resultado do baseline (`typecheck`, `test`, `build`) em `docs/inventory-mvp-v0.1.md`
- [x] T006 Inicializar Spec-Kit e separar specs `001-mercadin-open-source` e `002-gcp-pilot`
- [x] T007 Revisão e aprovação do mantenedor antes de iniciar a Fase 2

## Fase 2 — Skills e Ferramentas de Evolução
- [x] T008 Verificar skills já instaladas no ambiente
- [x] T009 Integrar/instalar Ponytail (`dietrichgebert/ponytail`)
- [x] T010 Integrar/instalar Impeccable (`pbakaus/impeccable`)
- [x] T011 Integrar/instalar `logo-design-skill` (`kaankiziltug`)
- [x] T012 Configurar **Playwright** (E2E) no workspace
- [x] T013 Avaliar e integrar **Graphify** ou **Archify** para mapa de arquitetura do monorepo
- [x] T014 Criar `docs/skills-workflow.md` (excluindo Tasteskill por ora)

## Fase 3 — Identidade Visual (Logo, Tipografia e Tokens)
- [x] T015 Propor e criar logotipo SVG (claro, escuro, ícone quadrado e favicon)
- [x] T016 Formalizar tokens semânticos e hierarquia tipográfica em `DESIGN.md` e CSS (`tabular-nums`, WCAG AA)
- [x] T017 Definir tokens de dark mode opcional compatíveis com os 6 presets `brand-*`

## Fase 3.5 — Migração do Frontend para Vue 3 (Paridade Total)
- [x] T018 Criar suíte Playwright E2E de contrato sobre o MVP React atual (PDV, peso, pagamento misto, produtos/CSV/WAC, caixa, clientes/fidelidade, login/PIN, IA)
- [x] T019 Criar estrutura Vue 3 (`<script setup>`, TypeScript, Vite, Tailwind, code-splitting) reusando `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai`
- [x] T020 Migrar telas de PDV, Produtos/Estoque, Caixa/Resumo Diário com a nova identidade visual
- [x] T021 Migrar telas de Clientes/Fidelidade, Controle de Acesso/RBAC/PIN, Entrada por IA e Admin/Temas
- [x] T022 Passar 100% da suíte Playwright E2E, Vitest, `typecheck` e `build` no Vue 3 antes do cutover

## Fase 4 — Qualidade, Segurança, Backend Agnóstico e CI/CD
- [x] T023 Criar `.env.example` completo e documentado (zero segredos reais)
- [x] T024 Estruturar `apps/api` opcional (SQLite local por padrão, `/health`, logs estruturados, interface plugável `SnapshotStorage`)
- [x] T025 Auditar segurança (headers, `zod`, sanitização CSV/HTML, CORS, rate limiting) e secret scan
- [x] T026 Criar `Dockerfile` genérico (agnóstico de provedor de nuvem)
- [x] T027 Configurar GitHub Actions CI/CD em `.github/workflows/`

## Fase 5 — Preparação para Lançamento Open Source
- [x] T028 Manter `LICENSE` (Apache-2.0) e revisar metadados em `package.json`
- [x] T029 Atualizar `README.md` (logo, catálogo de features, quickstart local em 2 comandos, links)
- [x] T030 Criar `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/` e `.github/PULL_REQUEST_TEMPLATE.md`
- [x] T031 Criar guias genéricos em `docs/deploy/` (Docker, Google Cloud Run, VPS/Fly/Railway)
- [ ] T032 Solicitar confirmação explícita antes de alterar visibilidade pública do repositório

## Fase 7 — IA de Baixo Custo, Feature Requests e Triagem Autônoma (MCP)
- [x] T033 Implementar proxy Gemini API (tier gratuito / Flash-Lite ou Flash) em `apps/api` com rate limiting + fallback BYOK/Ollama em `@mercadin/ai`
- [x] T034 Implementar formulário in-app de Feature Requests -> endpoint sanitizado -> GitHub Issues (`feature-request`, `triage:pending`)
- [x] T035 Criar ADR e scaffold do servidor MCP de triagem (`packages/mcp-triage`)
- [x] T036 Documentar fluxo de aprovação explícita (`approved-for-agents` ou confirmação no Antigravity) e delegação aos agentes
- [x] T037 Implementar notificador discreto de novas versões in-app (consulta leve e opt-in à API pública de GitHub Releases com cache 24h, offline-safe, `CHANGELOG.md` e prompt de atualização segura assistida por IA)
