# Tasks Checklist: Evolução Open Source e Piloto em Nuvem (GCP)

**Branch**: `feat/evolution-open-source` | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

## Fase 1 — Backup do MVP Atual & Spec-Kit
- [x] T001 Verificar estado do repositório (`git status`, branches, histórico, tags)
- [x] T002 Criar branch `backup/mvp-v0.1` e tag anotada `v0.1.0-mvp`
- [x] T003 Criar e trocar para branch de trabalho `feat/evolution-open-source`
- [x] T004 Levantar stack, pacotes, banco, variáveis de ambiente e comandos
- [x] T005 Registrar resultado do baseline (`typecheck`, `test`, `build`) em `docs/inventory-mvp-v0.1.md`
- [x] T006 Inicializar Spec-Kit (`.specify/`) e redigir Constituição, `spec.md`, `plan.md` e `tasks.md`
- [ ] T007 Revisão e aprovação do mantenedor antes de iniciar a Fase 2

## Fase 2 — Skills e Ferramentas de Evolução
- [ ] T008 Verificar skills já instaladas no ambiente
- [ ] T009 Integrar/instalar Ponytail (`dietrichgebert/ponytail`)
- [ ] T010 Integrar/instalar Impeccable (`pbakaus/impeccable`)
- [ ] T011 Integrar/instalar `logo-design-skill` (`kaankiziltug`)
- [ ] T012 Configurar **Playwright** (E2E) no workspace
- [ ] T013 Avaliar e integrar **Graphify** ou **Archify** para mapa de arquitetura do monorepo
- [ ] T014 Criar `docs/skills-workflow.md` documentando o papel de cada skill (excluindo Tasteskill por ora)

## Fase 3 — Identidade Visual (Logo, Tipografia e Tokens)
- [ ] T015 Propor e criar logotipo SVG (claro, escuro, ícone quadrado e favicon)
- [ ] T016 Formalizar tokens semânticos de design e hierarquia tipográfica em `DESIGN.md` e CSS (`tabular-nums`, contrastes WCAG AA)
- [ ] T017 Implementar suporte opcional a dark mode compatível com os 6 presets `brand-*`
- [ ] T018 Aplicar identidade visual às telas principais sem quebrar fluxos do MVP
- [ ] T019 Validar visualmente e rodar `typecheck`, `test` e `build`

## Fase 4 — Qualidade, Segurança e CI/CD
- [ ] T020 Criar `.env.example` completo e documentado (zero segredos reais)
- [ ] T021 Auditar segurança básica (headers, `zod`, sanitização CSV/HTML, CORS) e varredura de segredos
- [ ] T022 Implementar rate limiting nos endpoints críticos do backend
- [ ] T023 Configurar GitHub Actions CI (`.github/workflows/ci.yml`: install, typecheck, vitest, playwright, build, secret scan)
- [ ] T024 Configurar GitHub Actions CD controlado (staging/preview e produção protegida)

## Fase 5 — Preparação para Lançamento Open Source
- [ ] T025 Manter `LICENSE` (Apache-2.0) e revisar metadados em `package.json`
- [ ] T026 Atualizar `README.md` (visão geral, logo, arquitetura, quickstart local-first e nuvem)
- [ ] T027 Criar `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` e `SECURITY.md`
- [ ] T028 Criar `.github/ISSUE_TEMPLATE/` (bug, feature request) e `.github/PULL_REQUEST_TEMPLATE.md`
- [ ] T029 Solicitar confirmação explícita antes de qualquer exposição pública do repositório

## Fase 6 — Nuvem no Google Cloud (Piloto no Mercadinho do Colega)
- [ ] T030 Criar ADR `docs/adr/006-gcp-cloud-run-sqlite-gcs.md`
- [ ] T031 Criar `apps/api` com `@mercadin/core` (`better-sqlite3`), endpoints REST, `/health` e logs estruturados
- [ ] T032 Implementar persistência/snapshots versionados e rollback do SQLite no Google Cloud Storage (GCS)
- [ ] T033 Separar variáveis `dev`/`staging`/`prod`, criar script de seed de demonstração e `Dockerfile`
- [ ] T034 Criar `docs/gcp-pilot-checklist.md` (onboarding e testes de campo: produtos, estoque, caixa/vendas, bugs)
- [ ] T035 Solicitar confirmação explícita antes de provisionar recursos no Google Cloud

## Fase 7 — IA de Baixo Custo, Feature Requests e Triagem Autônoma (MCP)
- [ ] T036 Implementar proxy Gemini API (tier gratuito / Flash-Lite ou Flash) em `apps/api` com rate limiting + fallback BYOK em `@mercadin/ai`
- [ ] T037 Implementar formulário in-app de Feature Requests integrado a endpoint sanitizado -> GitHub Issues (`feature-request`, `triage:pending`)
- [ ] T038 Desenhar ADR e scaffold do servidor MCP de triagem (`packages/mcp-triage`) para leitura de issues/PRs e geração de parecer
- [ ] T039 Documentar fluxo de aprovação explícita (`approved-for-agents` ou confirmação no Antigravity) e delegação aos agentes
