# ADR 004 — Camada de IA Isolada (BYOK) e Revisão Humana Obrigatória

## Status

Accepted

## Contexto

Dar entrada manual em notas fiscais e recibos de fornecedores é uma das tarefas mais lentas no mercadinho. Modelos multimodais (como Gemini Flash) podem extrair itens de texto livre ou fotos de recibos, mas:
- Alucinações ou erros de OCR podem corromper estoque e custo médio se gravados automaticamente.
- Nem todo usuário quer configurar ou pagar por uma API de IA para operar um caixa local.
- A lógica central de finanças e estoque não pode depender de rede nem de bibliotecas de IA.

## Decisão

1. **Isolamento em `@mercadin/ai`:**
   - `@mercadin/core` não importa `@mercadin/ai`.
   - O PDV (`@mercadin/pos`) funciona 100% offline e sem qualquer chave de API configurada; sem chave, a aba de IA exibe um fallback amigável sem erros.

2. **BYOK (Bring Your Own Key):**
   - A chave da API do Gemini é fornecida pelo próprio usuário e armazenada apenas localmente no navegador (`localStorage`), sem backend intermediário.

3. **Human-in-the-Loop obrigatório:**
   - `@mercadin/ai` nunca escreve no SQLite e nunca calcula totais finais de dinheiro ou lucro.
   - Ele valida a saída estruturada com Zod, faz correspondência local determinística com o catálogo (EAN exato ou fuzzy matching de nomes em português) e devolve um rascunho (`StockEntryDraft`).
   - Somente após revisão, edição e confirmação explícita do operador a UI chama `service.recordStockEntry(...)` no `@mercadin/core`.

## Consequências

- **Positivas:** zero risco de IA corromper dados contábeis silenciosamente; baixo custo de manutenção; núcleo do sistema totalmente determinístico e testável offline.
- **Negativas / Trade-offs:** o usuário precisa confirmar os itens extraídos antes da gravação — o que é desejável em operações financeiras e de estoque.
