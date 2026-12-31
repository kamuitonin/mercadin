# Mercadin Constitution

Princípios arquiteturais, operacionais e de governança que regem o **Mercadin** como produto open source e suas implantações de referência em nuvem.

## Core Principles

### I. Proteção de Branch, Segurança e Confirmação Explícita (NON-NEGOTIABLE)
- Nunca alterar, sobrescrever ou fazer commit diretamente na branch `main`. Todo trabalho ocorre em branches dedicadas (ex.: `feat/evolution-open-source`) e o MVP original é preservado via tag/branch de backup (`backup/mvp-v0.1`, `v0.1.0-mvp`).
- Nunca expor chaves, tokens, senhas ou credenciais reais em commits, logs, testes ou documentação. Usar sempre variáveis de ambiente e `.env.example` sanitizado.
- Pedir confirmação explícita do mantenedor antes de:
  - qualquer ação destrutiva (deleção de dados/branches/recursos),
  - criação de recursos pagos em nuvem (Google Cloud ou terceiros),
  - exposição pública do repositório ou mudança de visibilidade no GitHub.

### II. Agnóstico de Nuvem e Local-First em 2 Comandos
- O repositório open source (`mercadin`) **não depende de nenhum provedor de nuvem**. Qualquer pessoa que clonar o projeto deve conseguir executá-lo localmente em poucos comandos (`pnpm install` + `pnpm dev`), sem conta em nuvem.
- Quando o backend HTTP opcional (`apps/api`) for utilizado, seu padrão local é **SQLite em arquivo no disco**. Backups/snapshots em nuvem entram apenas via interface plugável (`SnapshotStorage`: disco local, GCS, S3/R2).
- Guias de deploy em nuvem ficam em `docs/deploy/` de forma genérica e independente de cliente (Docker, Google Cloud Run, VPS/Fly/Railway).

### III. Separação entre Produto Open Source e Operação de Cliente
- Specs, variáveis, scripts operacionais e decisões específicas de um cliente ou piloto ficam **estritamente isolados** da spec do produto open source.
- No Spec-Kit:
  - `001-mercadin-open-source` descreve apenas o produto open source agnóstico de nuvem.
  - `002-gcp-pilot` descreve o piloto isolado no mercadinho do colega no Google Cloud (consumindo a imagem/build do produto).
- Segredos, domínios e dados reais de clientes nunca entram no repositório público.

### IV. Integridade de Domínio e Precisão Financeira
- Valores monetários são sempre inteiros em centavos (`*_cents`) e quantidades sempre inteiras em milésimos (`*_milli`). Proibido ponto flutuante para cálculos financeiros ou de estoque.
- Toda movimentação de estoque gera entrada imutável no ledger (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`).
- O custo médio ponderado (WAC) é recalculado a cada entrada de compra, com reset limpo ao sair de estoque zerado ou negativo.
- **Venda nunca bloqueia:** vender com estoque zerado ou negativo é permitido com aviso discreto ao operador.

### V. Frontend Alvo em Vue 3 com Paridade Validada
- O frontend oficial alvo do Mercadin é **Vue 3** (`<script setup>`, TypeScript, Vite, Tailwind CSS), preservando os pacotes `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` 100% agnósticos de framework.
- A migração a partir do MVP React (`backup/mvp-v0.1` / `v0.1.0-mvp`) deve ser guiada por **suíte E2E Playwright** garantindo 100% de paridade funcional antes de aposentar a implementação React.
- Mudanças de schema sempre passam por migrations versionadas no `@mercadin/core`.

### VI. IA Responsável, de Baixo Custo e Human-in-the-Loop
- Toda camada de IA (`@mercadin/ai` e proxy opcional no servidor) opera apenas como assistente: gera rascunhos ou pareceres para revisão humana obrigatória. Nunca escreve diretamente no banco de produção sem confirmação explícita.
- No servidor, suportar **Google Gemini API** (tier gratuito / Flash-Lite ou Flash) com rate limiting por sessão/IP, mantendo **BYOK** (chave própria do usuário) e Ollama como alternativas para self-hosters open source.
- No agente de triagem e delegação (MCP), nenhuma implementação automática é disparada sem aprovação explícita do mantenedor (`approved-for-agents` no GitHub ou confirmação direta no Antigravity).

### VII. Design System Disciplinado (Anti-Slop)
- Evoluir o contrato visual existente em `DESIGN.md`: paleta Warm Paper (`#F6F5F1`), Charcoal (`#161614`), hairline (`#E5E3DC`) e variáveis dinâmicas `brand-*`.
- Tipografia consistente: `DM Sans` para UI/títulos e `JetBrains Mono` com `tabular-nums` para preços, caixa, estoque, pesos e códigos de barras.
- Evitar card-dentro-de-card, gradientes decorativos, sombras pesadas e pills chamativas. Suportar dark mode de forma opcional respeitando contrastes acessíveis (WCAG AA).

### VIII. Qualidade, Testes e Verificação Incremental
- Trabalhar em fases curtas e verificáveis. Ao final de cada fase, apresentar resumo objetivo, arquivos alterados e comandos de validação.
- Nenhuma mudança entra sem passar por `typecheck`, testes automatizados (`vitest` / `playwright` quando aplicável), `build` e varredura básica contra segredos.

## Additional Constraints

- **Licença Open Source:** Apache License 2.0 (confirmada; já presente em `LICENSE` e `package.json`).
- **Gerenciador de Pacotes:** `pnpm` (`pnpm@12.29.0` via Corepack) em monorepo workspace (`packages/*`, `apps/*`).
- **Runtime Alvo:** Node.js >= 20 (validado em Node v24.19.0).
- **Documentação e Comunicação:** Idioma principal pt-BR para specs, onboarding e interface; código, tipos e nomes de APIs seguem a convenção do repositório.

## Development Workflow

1. Planejar e manter decisões registradas no Spec-Kit (`.specify/`), respeitando a separação entre produto (`001`) e implantações de clientes (`002`).
2. Executar uma fase por vez em branch de trabalho derivada de `feat/evolution-open-source`.
3. Validar tecnicamente antes de cada commit e manter commits atômicos com mensagens claras.
4. Revisar com o mantenedor nos pontos de pausa definidos antes de avançar para fases críticas (Fase 2, migração Vue 3, recursos GCP, visibilidade open source).

## Governance

- Esta Constituição prevalece sobre práticas informais e orienta revisões de PRs e decisões de agentes.
- Alterações nesta Constituição exigem registro da justificativa, atualização de versão e data, e aprovação do mantenedor.
- Complexidade arquitetural extra (novos serviços, dependências pesadas, reescrita de banco) deve ser justificada por escrito via ADR em `docs/adr/`.

**Version**: 2.0.0 | **Ratified**: 2026-12-31 | **Last Amended**: 2026-12-31
