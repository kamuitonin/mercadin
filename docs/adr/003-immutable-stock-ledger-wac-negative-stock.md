# ADR 003 — Ledger Imutável, Custo Médio Ponderado e Estoque Negativo

## Status

Accepted

## Contexto

Em um mercadinho real:
- Produtos frequentemente são vendidos antes de o operador dar entrada na nota fiscal de compra. Bloquear a venda no balcão prejudica o atendimento e perde o cliente.
- Preços de compra variam a cada reposição (muitas vezes em fardos/caixas, ex.: `2 × 12 = 24 un`), e o lojista precisa estimar lucro real baseado no custo vigente no momento da venda.
- Alterar apenas uma coluna `stock` sem histórico impede auditoria e estornos confiáveis.

## Decisão

1. **Ledger de estoque append-only (`stock_ledger`):**
   - Toda variação de estoque registra uma linha imutável com `type`:
     - `entrada_compra` (positivo)
     - `saida_venda` (negativo)
     - `ajuste_manual` (positivo ou negativo, com motivo obrigatório)
     - `estorno` (positivo, referenciando a venda estornada)
   - `products.stock_milli` é mantido atomicamente na mesma transação como projeção rápida do saldo atual.

2. **Custo médio ponderado (`calculateWeightedAverageCostCents`):**
   - Quando `currentStockMilli > 0`, o novo custo é:
     `Math.round((currentStockMilli * currentCostCents + incomingQtyMilli * incomingUnitCostCents) / (currentStockMilli + incomingQtyMilli))`
   - Quando `currentStockMilli <= 0` (zerado ou negativo), o custo é reiniciado para `incomingUnitCostCents`, evitando distorções matemáticas ao recuperar de saldo negativo.

3. **Venda nunca bloqueia por estoque insuficiente:**
   - `createSale` sempre conclui a venda (desde que haja caixa aberto e pagamento válido).
   - Se o saldo resultante ficar negativo, retorna `negativeStockWarnings` para a UI exibir um aviso discreto.

4. **Snapshots em `sale_items`:**
   - Cada item de venda grava `product_name`, `unit`, `unit_price_cents`, `unit_cost_cents` e `line_total_cents`, preservando relatórios históricos mesmo se o produto for editado ou excluído depois.

5. **Estorno de venda (`voidSale`):**
   - Marca `sales.status = 'voided'` com `void_reason`, devolve o estoque e insere entradas `estorno` no ledger.

## Consequências

- **Positivas:** operação de balcão fluida e resiliente; trilha completa de auditoria; lucro diário fiel ao custo da época da venda.
- **Negativas / Trade-offs:** saldos negativos exigem visibilidade na tela de Visão do Dia e Produtos para que o operador faça a reposição ou ajuste de inventário.
