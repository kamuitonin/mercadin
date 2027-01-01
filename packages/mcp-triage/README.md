# `@mercadin/mcp-triage`

Servidor MCP *read-only* (stdio JSON-RPC 2.0, zero dependências de runtime) para triagem de **Feature Requests** no GitHub com gate obrigatório de aprovação humana.

## Ferramentas expostas

- `list_pending_issues` — Lista issues abertas com a label `triage:pending` (ou filtro customizado).
- `evaluate_issue` — Gera parecer estruturado (clareza, aderência ao domínio, princípio local-first/agnóstico de nuvem e flags de risco).
- `check_approval_gate` — Verifica se a issue possui a label `approved-for-agents` ou confirmação explícita do mantenedor (`maintainerConfirmed: true`).
- `build_delegation_brief` — Gera o brief seguro de delegação para agentes (**bloqueado** se o gate não passar).

## Variáveis de ambiente

- `GITHUB_REPO` — padrão: `kamuitonin/mercadin`
- `GITHUB_TOKEN` — opcional (necessário apenas para repositórios privados ou maior rate limit; escopo mínimo *read-only*).
- `MCP_TRIAGE_AUTH_TOKEN` — opcional; quando definido, exige `params._meta.authToken` (ou `params.authToken`) correspondente em toda requisição JSON-RPC (exceto `ping`).

> **Nota de segurança (stdio):** quando `MCP_TRIAGE_AUTH_TOKEN` não estiver definido, o transporte `stdio` destina-se apenas a execução em ambiente local confiável de usuário único (processo filho gerenciado pelo host MCP). Mensagens acima de 1 MiB são rejeitadas automaticamente.

## Configuração no Antigravity

```json
{
  "mcpServers": {
    "mercadin-triage": {
      "command": "node",
      "args": ["packages/mcp-triage/dist/index.js"],
      "env": {
        "GITHUB_REPO": "kamuitonin/mercadin"
      }
    }
  }
}
```

## Build e testes

```bash
pnpm --filter @mercadin/mcp-triage build
pnpm --filter @mercadin/mcp-triage test
```
