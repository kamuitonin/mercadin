## Resumo

Descreva de forma objetiva o que este PR altera e por quê.

## Issue relacionada

Closes #

## Tipo de mudança

- [ ] `feat` (nova funcionalidade)
- [ ] `fix` (correção de bug)
- [ ] `docs` (documentação)
- [ ] `refactor` (refatoração sem alteração funcional)
- [ ] `test` (testes unitários, integração ou E2E)
- [ ] `chore` (build, CI, dependências)

## Checklist de verificação

- [ ] `pnpm security:scan` passou (zero segredos/credenciais expostos)
- [ ] `pnpm typecheck` passou
- [ ] `pnpm test` passou
- [ ] `pnpm build` passou
- [ ] `pnpm test:e2e` passou (obrigatório quando alterar UI ou fluxos de usuário)

## Regras arquiteturais

- [ ] Valores monetários usam inteiros (`*_cents`) e quantidades usam milésimos (`*_milli`)
- [ ] Mudanças de estoque respeitam o ledger imutável e venda nunca bloqueia
- [ ] Pacotes `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` permanecem agnósticos de framework e de nuvem
- [ ] Nenhum dado real de cliente, domínio privado ou arquivo `.env` foi incluído
