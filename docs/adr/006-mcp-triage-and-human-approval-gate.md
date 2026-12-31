# ADR 006 — Servidor MCP de Triagem e Gate de Aprovação Humana

## Status

Accepted

## Contexto

Com o formulário in-app de sugestões (Feature Requests) criando issues no GitHub com as labels `feature-request` e `triage:pending`, o mantenedor precisa de uma forma estruturada de priorizar demandas sem conceder autonomia irrestrita a agentes de IA sobre o repositório.

Issues vindas da internet são **entrada não confiável**: podem conter texto vago, pedidos fora do escopo local-first/agnóstico de nuvem ou tentativas de *prompt injection*.

## Decisão

1. **Pacote isolado e read-only (`packages/mcp-triage`):**
   - Zero dependências de runtime (Node.js built-in `fetch` + transporte stdio JSON-RPC 2.0 mínimo).
   - Faz apenas leitura de issues na API do GitHub; não escreve, não faz merge e não dispara deploys.

2. **Rubrica determinística de avaliação (`evaluate_issue`):**
   - Avalia clareza, aderência ao domínio (PDV, estoque, caixa, fidelidade, IA, open source), respeito aos princípios local-first/agnóstico de nuvem e sinais de risco (pagamentos, auth/RBAC, migrations de schema, lock-in de nuvem).
   - Sempre retorna parecer estruturado em Markdown para revisão humana.

3. **Gate obrigatório de aprovação explícita (`check_approval_gate` / `build_delegation_brief`):**
   - Um brief de delegação para agentes só é liberado se a issue possuir a label **`approved-for-agents`** no GitHub **ou** se o mantenedor confirmar explicitamente no Antigravity (`maintainerConfirmed: true`).
   - Todo brief inclui instruções defensivas para tratar o conteúdo da issue como requisito não confiável, trabalhar apenas em branch `feat/issue-<n>` e validar `typecheck`/`test`/`build`.

## Consequências

- **Positivas:** triagem rápida e padronizada; superfície mínima de ataque; zero risco de implementação automática sem aprovação humana; zero dependência pesada.
- **Negativas / Trade-offs:** transporte MCP stdio minimalista cobre apenas `initialize`, `ping`, `tools/list` e `tools/call`; migrar para `@modelcontextprotocol/sdk` se recursos/prompts/SSE forem necessários no futuro.
