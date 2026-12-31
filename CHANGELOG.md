# Changelog

Todas as mudanças relevantes do **Mercadin** serão documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto adota [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Unreleased]

### Added
- **Proxy de IA no servidor (`POST /api/v1/ai/extract`)** em `apps/api` com rate limiting dedicado, fail-closed quando `GEMINI_API_KEY` não está configurada e suporte a fallback BYOK/Ollama em `@mercadin/ai`.
- **Formulário in-app de sugestões (`FeatureRequestModal`)** e endpoint sanitizado `POST /api/v1/feature-requests` criando GitHub Issues com labels `feature-request` e `triage:pending` (com fallback para link pré-preenchido no GitHub em modo offline/local-first).
- **Servidor MCP de triagem (`packages/mcp-triage`)** *read-only* com rubrica determinística e gate obrigatório de aprovação explícita (`approved-for-agents` ou confirmação direta no Antigravity).
- **ADR 006** (`docs/adr/006-mcp-triage-and-human-approval-gate.md`) e guia de fluxo (`docs/triage-workflow.md`).
- **Notificador discreto de novas versões in-app** (opt-in, cache 24h, offline-safe, consulta à API pública de GitHub Releases) com prompt copiável de atualização segura assistida por IA.
- **Guias de deploy genéricos** em `docs/deploy/` (Docker, Google Cloud Run, VPS/Fly/Railway) e guia não técnico `COMECE-AQUI.md`.
- **Backend HTTP opcional e agnóstico de nuvem (`apps/api`)** com SQLite local, `/health`, logs estruturados, headers de segurança, CORS restrito, rate limiting e interface plugável `SnapshotStorage`.
- **Migração do frontend para Vue 3** (`<script setup>`, TypeScript, Vite, Tailwind CSS) com paridade validada pela suíte Playwright E2E.
- **Identidade visual Mercadin** (logotipo SVG claro/escuro, ícone e favicon), tokens semânticos WCAG AA e suporte a dark mode.

## [0.1.0] — MVP (`v0.1.0-mvp`)

### Added
- Frente de caixa (PDV) local-first com `sql.js` + IndexedDB, scanner de câmera, venda por peso e pagamento misto (Dinheiro, Pix, Cartão).
- Cadastro de produtos, importação CSV segura, ledger de estoque imutável e custo médio ponderado (WAC).
- Sessão de caixa (abertura, sangria, reforço, fechamento) e resumo diário.
- Clientes e cartão fidelidade com normalização E.164 e disparo SMS/WhatsApp.
- Autenticação opt-in (`@mercadin/auth`), RBAC, PIN pad, aprovação de supervisor e audit log.
- Entrada de estoque assistida por IA (`@mercadin/ai`) com Gemini BYOK, Ollama e matcher fuzzy determinístico.
