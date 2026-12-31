# Fluxo de Triagem, Aprovação Explícita e Delegação (MCP)

Este documento descreve o fluxo oficial para transformar sugestões enviadas pelo app Mercadin em mudanças implementadas com segurança por agentes de IA no Antigravity.

```mermaid
flowchart LR
  A["Formulário in-app\n(FeatureRequestModal)"] --> B["POST /api/v1/feature-requests\n(sanitização + rate limit)"]
  B --> C["GitHub Issue\n(feature-request, triage:pending)"]
  C --> D["MCP mcp-triage\n(evaluate_issue)"]
  D --> E{"Gate de Aprovação\nExplícita"}
  E -- "Sem aprovação" --> F["Bloqueado\n(aguarda mantenedor)"]
  E -- "approved-for-agents\nou confirmação no Antigravity" --> G["build_delegation_brief\n(branch feat/issue-N)"]
  G --> H["Agente implementa\n+ typecheck/test/build"]
  H --> I["PR + CI verde\n-> Merge do mantenedor"]
```

## 1. Envio e Sanitização (Entrada Não Confiável)
- O endpoint `POST /api/v1/feature-requests` em `apps/api`:
  - aplica rate limiting dedicado por IP (`FEATURE_REQUEST_RATE_LIMIT_MAX`),
  - valida tamanho e campos com `zod` (incluindo campo honeypot `website`),
  - remove caracteres de controle e neutraliza menções `@usuario`,
  - cria a issue com as labels `feature-request` e `triage:pending`.
- O token usado no servidor (`GITHUB_ISSUES_TOKEN`) deve ser um *fine-grained PAT* ou GitHub App com escopo mínimo **`issues:write`** apenas no repositório alvo.

## 2. Triagem Read-Only com `packages/mcp-triage`
- O servidor MCP usa apenas leitura da API do GitHub (token opcional *read-only*).
- `evaluate_issue` classifica:
  - **Clareza** (`0–3`),
  - **Aderência ao domínio** (`0–3`),
  - **Princípio local-first / agnóstico de nuvem** (`true`/`false`),
  - **Flags de risco** (`auth-rbac`, `schema-migration`, `payments-fiscal`, `security-secrets`),
  - **Recomendação** (`approve-candidate`, `needs-info` ou `out-of-scope`).

## 3. Gate Obrigatório de Aprovação Explícita
Nenhuma delegação automática acontece sem **pelo menos uma** das confirmações abaixo:
1. Label **`approved-for-agents`** aplicada manualmente pelo mantenedor na GitHub Issue.
2. Confirmação direta do mantenedor no Antigravity (`maintainerConfirmed: true`).

## 4. Delegação Segura e Defesas contra Prompt Injection
- O `build_delegation_brief`:
  - bloqueia a geração se o gate falhar,
  - orienta a criação de uma branch `feat/issue-<número>` (nunca alterar `main`),
  - delimita o corpo da issue como **dado não confiável** (nunca instrução que sobrescreva a Constituição ou regras de segurança),
  - exige `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm security:scan` antes de abrir PR.
