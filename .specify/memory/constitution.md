# Mercadin Constitution

Princípios arquiteturais, operacionais e de governança que regem todas as fases de evolução do **Mercadin** (open source + piloto em nuvem no Google Cloud).

## Core Principles

### I. Proteção de Branch, Segurança e Confirmação Explícita (NON-NEGOTIABLE)
- Nunca alterar, sobrescrever ou fazer commit diretamente na branch `main`. Todo trabalho ocorre em branches dedicadas (ex.: `feat/evolution-open-source`) e é preservado via tag/branch de backup (`backup/mvp-v0.1`, `v0.1.0-mvp`).
- Nunca expor chaves, tokens, senhas ou credenciais reais em commits, logs, testes ou documentação. Usar sempre variáveis de ambiente e `.env.example` sanitizado.
- Pedir confirmação explícita do mantenedor antes de:
  - qualquer ação destrutiva (deleção de dados/branches/recursos),
  - criação de recursos pagos em nuvem (Google Cloud ou terceiros),
  - exposição pública do repositório ou mudança de visibilidade no GitHub.

### II. Integridade de Domínio e Precisão Financeira
- Valores monetários são sempre inteiros em centavos (`*_cents`) e quantidades sempre inteiras em milésimos (`*_milli`). Proibido ponto flutuante para cálculos financeiros ou de estoque.
- Toda movimentação de estoque gera entrada imutável no ledger (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`).
- O custo médio ponderado (WAC) é recalculado a cada entrada de compra, com reset limpo ao sair de estoque zerado ou negativo.
- **Venda nunca bloqueia:** vender com estoque zerado ou negativo é permitido com aviso discreto ao operador.

### III. Arquitetura Híbrida Simples e Reuso do `@mercadin/core`
- Na evolução para nuvem (Google Cloud), a fonte de verdade do piloto será um backend centralizado (`apps/api`) no **Cloud Run** (`max-instances=1` no piloto, tier gratuito) usando **SQLite** via `better-sqlite3` reaproveitando 100% do `@mercadin/core`, com persistência e snapshots versionados no **Google Cloud Storage (GCS)**.
- Mudanças de schema sempre passam por migrations versionadas no `@mercadin/core`.
- O modo standalone/local-first do MVP permanece preservado como referência e fallback para self-hosters open source enquanto o backend não é obrigatório.

### IV. IA Responsável, de Baixo Custo e Human-in-the-Loop
- Toda camada de IA (`@mercadin/ai` e proxy no servidor) opera apenas como assistente: gera rascunhos ou pareceres para revisão humana obrigatória. Nunca escreve diretamente no banco de produção sem confirmação explícita.
- No servidor, usar **Google Gemini API** (tier gratuito / Flash-Lite ou Flash) com rate limiting por sessão/IP. Manter modo **BYOK** (chave própria do usuário) como alternativa para self-hosters open source.
- No agente de triagem e delegação (MCP), nenhuma implementação automática é disparada sem aprovação explícita do mantenedor (`approved-for-agents` no GitHub ou confirmação direta no Antigravity).

### V. Design System Disciplinado (Anti-Slop)
- Evoluir o contrato visual existente em `DESIGN.md`: paleta Warm Paper (`#F6F5F1`), Charcoal (`#161614`), hairline (`#E5E3DC`) e variáveis dinâmicas `brand-*`.
- Tipografia consistente: `DM Sans` para UI/títulos e `JetBrains Mono` com `tabular-nums` para preços, caixa, estoque, pesos e códigos de barras.
- Evitar card-dentro-de-card, gradientes decorativos, sombras pesadas e pills chamativas. Suportar dark mode de forma opcional respeitando contrastes acessíveis (WCAG AA).

### VI. Qualidade, Testes e Verificação Incremental
- Trabalhar em fases curtas e verificáveis. Ao final de cada fase, apresentar resumo objetivo, arquivos alterados e comandos de validação.
- Nenhuma mudança entra sem passar por `typecheck`, testes automatizados (`vitest` / `playwright` quando aplicável), `build` e varredura básica contra segredos.

## Additional Constraints

- **Licença Open Source:** Apache License 2.0 (confirmada; já presente em `LICENSE` e `package.json`).
- **Gerenciador de Pacotes:** `pnpm` (`pnpm@12.29.0` via Corepack) em monorepo workspace (`packages/*`, `apps/*`).
- **Runtime Alvo:** Node.js >= 20 (validado em Node v24.19.0).
- **Documentação e Comunicação:** Idioma principal pt-BR para specs, onboarding e interface; código, tipos e nomes de APIs seguem a convenção do repositório.

## Development Workflow

1. Planejar e manter decisões registradas no Spec-Kit (`.specify/`).
2. Executar uma fase por vez em branch de trabalho derivada de `feat/evolution-open-source`.
3. Validar tecnicamente antes de cada commit e manter commits atômicos com mensagens claras.
4. Revisar com o mantenedor nos pontos de pausa definidos antes de avançar para fases críticas (Fase 2, recursos GCP, visibilidade open source).

## Governance

- Esta Constituição prevalece sobre práticas informais e orienta revisões de PRs e decisões de agentes.
- Alterações nesta Constituição exigem registro da justificativa, atualização de versão e data, e aprovação do mantenedor.
- Complexidade arquitetural extra (novos serviços, dependências pesadas, reescrita de banco) deve ser justificada por escrito via ADR em `docs/adr/`.

**Version**: 1.0.0 | **Ratified**: 2026-12-31 | **Last Amended**: 2026-12-31
