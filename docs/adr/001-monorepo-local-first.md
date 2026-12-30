# ADR 001 — Monorepo e Arquitetura Local-First

## Status

Accepted

## Contexto

O Mercadin é um PDV e gestor de estoque para mercadinhos de bairro, onde:
- A internet pode ser instável ou inexistente durante o expediente.
- O lojista precisa abrir o sistema rapidamente em um tablet ou computador comum, sem provisionar servidores ou bancos de dados na nuvem.
- As regras de negócio precisam ser compartilháveis entre o app web (navegador) e testes automatizados ou ferramentas CLI/futuros apps desktop (Node.js).

## Decisão

1. **Monorepo com pnpm workspaces:**
   - `@mercadin/core`: domínio puro em TypeScript, sem dependências de React, DOM ou IA. Expõe entrypoints separados:
     - `@mercadin/core` (browser-safe)
     - `@mercadin/core/node` (`BetterSqlite3Adapter`)
     - `@mercadin/core/web` (`SqlJsAdapter` + IndexedDB)
   - `@mercadin/ai`: camada 100% opcional e isolada para extração assistida de notas/recibos.
   - `@mercadin/pos`: aplicação frontend React + Vite + Tailwind.

2. **Local-First no Navegador sem COOP/COEP/OPFS:**
   - Em vez de exigir OPFS (que depende de headers HTTP `Cross-Origin-Opener-Policy` e `Cross-Origin-Embedder-Policy` nem sempre disponíveis em hospedagem estática simples), o adapter web usa `sql.js` (SQLite em WebAssembly) com persistência automática de snapshot binário em IndexedDB.

## Consequências

- **Positivas:** funciona offline desde o primeiro carregamento; implantação estática simples; testes rápidos e determinísticos no Node via `better-sqlite3` em memória; separação clara entre domínio, IA e UI.
- **Negativas / Trade-offs:** o snapshot completo do banco é exportado para o IndexedDB a cada mutação/commit. Para o volume de um mercadinho de bairro (dezenas de milhares de linhas), o custo é baixo e totalmente aceitável na PoC.
