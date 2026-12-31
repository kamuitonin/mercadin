# Contribuindo com o Mercadin

Obrigado por considerar contribuir com o **Mercadin**! Este guia reúne o necessário para configurar o ambiente, respeitar as invariantes do projeto e abrir pull requests limpos.

## Pré-requisitos

- **Node.js >= 20** (recomendado v22 ou v24)
- **pnpm** via Corepack (`corepack enable`)
- **Git**

## Configurando o ambiente local

```bash
git clone https://github.com/kamuitonin/mercadin.git
cd mercadin
pnpm install
pnpm dev
```

> **Windows PowerShell:** caso scripts `.ps1` estejam bloqueados pela política de execução, substitua `pnpm` por `corepack.cmd pnpm`.

Para testar o backend HTTP opcional (`apps/api`), copie `.env.example` para `.env` (sem nunca commitar `.env`) e execute:

```bash
pnpm dev:api
```

## Estrutura do monorepo

- `packages/core` (`@mercadin/core`) — domínio puro, schema SQLite, migrations e adapters (`sql.js` e `better-sqlite3`). **100% agnóstico de framework e de nuvem.**
- `packages/auth` (`@mercadin/auth`) — autenticação opt-in, RBAC, WebAuthn e audit log.
- `packages/ai` (`@mercadin/ai`) — assistente de IA (Gemini BYOK, Ollama e matcher fuzzy).
- `apps/pos` (`@mercadin/pos`) — frontend oficial em **Vue 3** (`<script setup>`, TypeScript, Vite, Tailwind CSS).
- `apps/api` (`@mercadin/api`) — backend HTTP opcional com SQLite em disco local e interface `SnapshotStorage` plugável.
- `e2e/` — suíte Playwright E2E de contrato funcional.

## Regras arquiteturais obrigatórias

1. **Precisão inteira:** valores monetários usam centavos inteiros (`*_cents`) e quantidades usam milésimos inteiros (`*_milli`). Não use ponto flutuante em cálculos financeiros ou de estoque.
2. **Ledger imutável:** toda movimentação de estoque gera entrada em `entrada_compra`, `saida_venda`, `ajuste_manual` ou `estorno`.
3. **Venda nunca bloqueia:** estoque zerado ou negativo exibe aviso discreto, mas nunca impede o fechamento da venda.
4. **Pacotes puros:** não importe código de UI (Vue/DOM) dentro de `packages/core`, `packages/auth` ou `packages/ai`.
5. **IA com revisão humana:** a camada `@mercadin/ai` apenas gera rascunhos/pareceres; nunca escreve diretamente no banco sem confirmação explícita do usuário.
6. **Agnóstico de nuvem:** novas funcionalidades não devem exigir conta em provedor de nuvem para rodar localmente.
7. **Identidade visual:** siga o contrato em [DESIGN.md](DESIGN.md) (Warm Paper `#F6F5F1`, Charcoal `#161614`, `DM Sans` e `JetBrains Mono` com `tabular-nums`, sem card-dentro-de-card ou gradientes decorativos).
8. **Zero segredos:** nunca commite tokens, chaves de API, senhas, arquivos `.env` reais ou dados de clientes.

## Fluxo de branches e commits

1. Crie uma branch a partir da branch de desenvolvimento/integração indicada no repositório (nunca faça push direto em `main`).
2. Mantenha commits atômicos com mensagens claras no padrão Conventional Commits:
   - `feat(pos): ...`
   - `fix(core): ...`
   - `docs: ...`
   - `test(e2e): ...`
   - `chore: ...`
3. Para mudanças arquiteturais relevantes (novo serviço, dependência pesada ou mudança de armazenamento), registre uma ADR em `docs/adr/`.

## Checklist antes de abrir um PR

Execute todos os comandos abaixo e garanta que passem sem erros:

```bash
pnpm security:scan
pnpm typecheck
pnpm test
pnpm build
```

Se a mudança afetar interface ou fluxos do usuário, rode também a suíte E2E:

```bash
pnpm test:e2e
```

## Código de Conduta e Licença

- Toda participação neste projeto é regida pelo [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Ao enviar uma contribuição, você concorda que ela será licenciada sob a mesma licença do projeto: [Apache License 2.0](LICENSE).
