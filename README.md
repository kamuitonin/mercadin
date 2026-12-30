# Mercadin

PDV (Ponto de Venda) e gestão de estoque open-source, **local-first**, feito para mercadinhos e comércios de bairro.

> Open-source, local-first POS & inventory manager for neighborhood grocery stores.

## Principais Características

- **100% Local-First / Offline:** funciona totalmente no navegador usando SQLite via WebAssembly (`sql.js`) com persistência automática em IndexedDB — sem necessidade de servidor ou headers COOP/COEP/OPFS.
- **Precisão Inteira:** dinheiro sempre em centavos (`*_cents`) e quantidades sempre em milésimos (`*_milli`), eliminando erros de ponto flutuante (`0.1 + 0.2 !== 0.3`).
- **Ledger de Estoque Imutável:** toda movimentação (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`) gera um registro auditável.
- **Custo Médio Ponderado:** atualizado automaticamente em cada entrada de estoque (com reset limpo ao recuperar de estoque zerado ou negativo).
- **Venda Nunca Bloqueia:** permite vender com estoque zerado ou negativo exibindo apenas um aviso discreto.
- **Pagamento Misto:** combine Dinheiro (com cálculo de troco), Pix e Cartão na mesma venda.
- **Sessão de Caixa Completa:** abertura com troco inicial, sangria, reforço, saldo esperado em tempo real e fechamento com apuração de diferença.
- **Entrada por IA Opcional (BYOK):** camada isolada em `@mercadin/ai` usando Gemini Flash com chave própria do usuário (`localStorage`). Retorna apenas um rascunho para revisão humana obrigatória — nunca escreve diretamente no banco.

## Estrutura do Monorepo

```text
mercadin/
├── apps/
│   └── pos/              # @mercadin/pos — Interface React + Vite + Tailwind (tablet & desktop)
├── packages/
│   ├── core/             # @mercadin/core — Domínio puro, schema SQLite, migrations e adapters (Node/Web)
│   └── ai/               # @mercadin/ai — Cliente Gemini Flash BYOK + matcher fuzzy determinístico
├── docs/
│   └── adr/              # Architecture Decision Records
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

## Como Executar

### Pré-requisitos

- Node.js >= 20 (recomendado v22 ou v24)
- `pnpm` via Corepack

### Instalação

```bash
pnpm install
```

> **Windows PowerShell:** se a política de execução bloquear scripts `.ps1`, use `corepack.cmd pnpm ...` no lugar de `pnpm ...`.

### Desenvolvimento

```bash
pnpm dev
```

### Verificação de Tipos, Testes e Build

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Documentação de Arquitetura (ADRs)

- [ADR 001 — Monorepo e Arquitetura Local-First](docs/adr/001-monorepo-local-first.md)
- [ADR 002 — DbAdapter Assíncrono e Precisão Inteira](docs/adr/002-async-db-adapter-integer-precision.md)
- [ADR 003 — Ledger Imutável, Custo Médio Ponderado e Estoque Negativo](docs/adr/003-immutable-stock-ledger-wac-negative-stock.md)
- [ADR 004 — Camada de IA Isolada (BYOK) e Revisão Humana Obrigatória](docs/adr/004-isolated-ai-byok-human-in-the-loop.md)

## Licença

[Apache License 2.0](LICENSE)
