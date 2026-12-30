# ADR 002 — DbAdapter Assíncrono e Precisão Inteira

## Status

Accepted

## Contexto

- O `better-sqlite3` (Node) é síncrono, enquanto drivers de navegador (IndexedDB, `sql.js` init, futuros workers/OPFS/Tauri) são assíncronos.
- Usar números de ponto flutuante (`REAL`/`float`) para dinheiro ou peso gera erros clássicos de arredondamento e divergências em fechamento de caixa e estoque.
- Chamadas assíncronas concorrentes em uma mesma conexão SQLite podem intercalar `BEGIN`/`COMMIT`/`ROLLBACK` e corromper transações.

## Decisão

1. **Interface `DbAdapter` 100% assíncrona:** todos os métodos (`init`, `query`, `queryOne`, `execute`, `exec`, `transaction`, `close`) retornam `Promise`.
2. **`AsyncMutex` FIFO interno:** tanto `BetterSqlite3Adapter` quanto `SqlJsAdapter` serializam operações e transações através de um mutex FIFO em memória, impedindo interleaving de transações.
3. **Aritmética exclusivamente inteira no domínio e no SQLite:**
   - Valores monetários em centavos inteiros (`*_cents`).
   - Quantidades em milésimos inteiros (`*_milli`), permitindo representar unidades (`1 un = 1000`) e pesos (`0,350 kg = 350`) com a mesma precisão.
   - Arredondamento explícito via `Math.round` apenas em funções puras (`calculateLineTotalCents`, `calculateWeightedAverageCostCents`, `convertPackageToMilli`).
4. **Identificadores UUIDv7:** PKs geradas no cliente com `generateUuidV7()` (RFC 9562), ordenáveis cronologicamente e com contador monotônico intra-milissegundo.
5. **Soft delete consistente:** todas as 7 tabelas principais possuem `created_at`, `updated_at` e `deleted_at`.

## Consequências

- **Positivas:** portabilidade total entre Node e Web; zero bugs de ponto flutuante; histórico auditável e ordenável por PK; transações seguras sob concorrência assíncrona.
- **Negativas / Trade-offs:** formatação e conversão de entrada (`R$` / `kg` ↔ inteiros) devem ser feitas nas bordas (UI e testes).
