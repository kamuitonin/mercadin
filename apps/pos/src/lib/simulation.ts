import {
  matchExtractedItemsToCatalog,
  type ExtractedStockItem,
  type StockEntryDraft,
} from '@mercadin/ai';
import {
  calculateLineTotalCents,
  type MercadinService,
  type Product,
} from '@mercadin/core';

export interface SimulationResult {
  openedNewSession: boolean;
  sessionId: string;
  stockEntryDescription: string;
  salesCreated: number;
  voidedSales: number;
  sangriaAmountCents: number;
  negativeStockTriggered: boolean;
  simulatedAiDraft: StockEntryDraft;
  highlights: string[];
}

export function buildSimulatedAiDraft(products: Product[]): StockEntryDraft {
  const soda =
    products.find((p) => p.ean === '7894900011517') ??
    products.find((p) => p.unit === 'un') ??
    null;
  const sugar =
    products.find((p) => p.name.toLowerCase().includes('açúcar')) ??
    products.find((p) => p.name.toLowerCase().includes('acucar')) ??
    products[1] ??
    null;

  const extractedItems: ExtractedStockItem[] = [
    {
      rawName: soda?.name ?? 'Refrigerante Lata 350ml',
      ean: soda?.ean ?? '7894900011517',
      unit: soda?.unit ?? 'un',
      quantity: 24,
      packageCount: 2,
      unitsPerPackage: 12,
      unitCostCents: 275,
      totalCostCents: 6600,
      confidence: 0.98,
      notes: 'Simulação: match por EAN exato',
    },
    {
      rawName: sugar ? 'Acucar Crist 1kg' : 'Cafe Torado 500g',
      ean: null,
      unit: 'un',
      quantity: 10,
      packageCount: null,
      unitsPerPackage: null,
      unitCostCents: 390,
      totalCostCents: 3900,
      confidence: 0.86,
      notes: 'Simulação: match fuzzy com erro de digitação/acento',
    },
  ];

  const matchedItems = matchExtractedItemsToCatalog(extractedItems, products);

  return {
    source: 'text',
    model: 'demo-simulation',
    provider: 'ollama',
    generatedAt: new Date().toISOString(),
    requiresHumanReview: true,
    supplierName: 'Distribuidora Bairro Demo Ltda',
    documentDate: new Date().toISOString().slice(0, 10),
    rawNotes:
      'Rascunho gerado pelo Modo Simulação para demonstrar a revisão humana obrigatória antes de gravar no ledger.',
    items: matchedItems,
  };
}

/**
 * Runs a realistic neighborhood grocery day simulation using the real MercadinService.
 */
export async function runDaySimulation(service: MercadinService): Promise<SimulationResult> {
  const highlights: string[] = [];

  // 1. Open cash session if closed
  let session = await service.getOpenCashSession();
  let openedNewSession = false;
  if (!session) {
    session = await service.openCashSession({
      openingFloatCents: 15000,
      notes: 'Sessão aberta automaticamente pelo Modo Simulação',
    });
    openedNewSession = true;
    highlights.push('Caixa aberto com troco inicial de 150,00.');
  } else {
    highlights.push('Sessão de caixa aberta reutilizada para a simulação.');
  }

  let products = await service.listProducts();
  const findByPart = (part: string) =>
    products.find((p) => p.name.toLowerCase().includes(part.toLowerCase()));

  const soda = findByPart('refrigerante') ?? products.find((p) => p.unit === 'un') ?? products[0];
  const milk = findByPart('leite') ?? products.find((p) => p.unit === 'un') ?? products[0];
  const bread = findByPart('pão') ?? products.find((p) => p.unit === 'kg') ?? products[0];
  const banana = findByPart('banana') ?? products.find((p) => p.stockMilli <= 0) ?? products[0];
  const rice = findByPart('arroz') ?? products[0];
  const coffee = findByPart('café') ?? products[0];

  // 2. Stock entry with package multiplier (2 fardos x 12 = 24 un)
  let stockEntryDescription = '';
  if (soda) {
    await service.recordStockEntry({
      productId: soda.id,
      packageCount: 2,
      unitsPerPackage: 12,
      unitCostCents: 265,
      reason: 'Simulação: 2 fardos × 12 un (atualização de custo médio)',
    });
    stockEntryDescription = `Entrada de 2 fardos × 12 un de ${soda.name}`;
    highlights.push(`${stockEntryDescription} com recálculo automático do custo médio ponderado.`);
  }

  // Refresh products after entry
  products = await service.listProducts();
  let salesCreated = 0;
  let voidedSales = 0;
  let negativeStockTriggered = false;

  const makeSale = async (
    items: Array<{ product: Product; qtyMilli: number }>,
    payments: Array<{ method: string; amountCents: number; receivedCents?: number }>,
  ) => {
    const res = await service.createSale({
      cashSessionId: session!.id,
      items: items.map((i) => ({ productId: i.product.id, qtyMilli: i.qtyMilli })),
      payments,
    });
    salesCreated += 1;
    if (res.negativeStockWarnings.length > 0) {
      negativeStockTriggered = true;
    }
    return res.sale;
  };

  // Sale 1: Weighable item (kg) + unit item, paid in Cash with change
  if (bread && milk) {
    const breadQty = bread.unit === 'kg' ? 350 : 1000;
    const total1 =
      calculateLineTotalCents(breadQty, bread.priceCents) +
      calculateLineTotalCents(2000, milk.priceCents);
    await makeSale(
      [
        { product: bread, qtyMilli: breadQty },
        { product: milk, qtyMilli: 2000 },
      ],
      [{ method: 'cash', amountCents: total1, receivedCents: total1 + 500 }],
    );
    highlights.push('Venda 1: item pesável (kg) + pagamento em Dinheiro com troco.');
  }

  // Sale 2: Mixed payment (Cash + Pix)
  if (rice && coffee) {
    const total2 =
      calculateLineTotalCents(1000, rice.priceCents) +
      calculateLineTotalCents(1000, coffee.priceCents);
    const half = Math.round(total2 / 2);
    await makeSale(
      [
        { product: rice, qtyMilli: 1000 },
        { product: coffee, qtyMilli: 1000 },
      ],
      [
        { method: 'cash', amountCents: half, receivedCents: half + 200 },
        { method: 'pix', amountCents: total2 - half },
      ],
    );
    highlights.push('Venda 2: pagamento misto (Dinheiro + Pix).');
  }

  // Sale 3: Zero/low-stock item (non-blocking sale) paid with Card
  if (banana) {
    const bananaQty = banana.unit === 'kg' ? 1200 : 2000;
    const total3 = calculateLineTotalCents(bananaQty, banana.priceCents);
    await makeSale(
      [{ product: banana, qtyMilli: bananaQty }],
      [{ method: 'card', amountCents: total3 }],
    );
    highlights.push(`Venda 3: ${banana.name} (estoque zerado/negativo permitido sem bloqueio).`);
  }

  // Sale 4: Simple Pix sale
  if (soda) {
    const total4 = calculateLineTotalCents(3000, soda.priceCents);
    await makeSale([{ product: soda, qtyMilli: 3000 }], [{ method: 'pix', amountCents: total4 }]);
  }

  // Sale 5: Voided sale (demonstrates estorno restoring stock & ledger)
  if (milk) {
    const total5 = calculateLineTotalCents(2000, milk.priceCents);
    const saleToVoid = await makeSale(
      [{ product: milk, qtyMilli: 2000 }],
      [{ method: 'cash', amountCents: total5, receivedCents: total5 }],
    );
    await service.voidSale(saleToVoid.id, 'Simulação: cliente desistiu da compra');
    voidedSales += 1;
    highlights.push('Venda 5: estornada com devolução automática ao estoque/ledger.');
  }

  // 3. Record 1 sangria
  const sangriaAmountCents = 4000;
  await service.recordCashMovement({
    cashSessionId: session.id,
    type: 'sangria',
    amountCents: sangriaAmountCents,
    reason: 'Simulação: retirada de segurança para cofre',
  });
  highlights.push('Sangria registrada e descontada do saldo esperado em caixa.');

  // 4. Build simulated AI receipt draft for human review
  const updatedProducts = await service.listProducts();
  const simulatedAiDraft = buildSimulatedAiDraft(updatedProducts);

  return {
    openedNewSession,
    sessionId: session.id,
    stockEntryDescription,
    salesCreated,
    voidedSales,
    sangriaAmountCents,
    negativeStockTriggered,
    simulatedAiDraft,
    highlights,
  };
}
