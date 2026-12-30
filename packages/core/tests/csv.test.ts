import { describe, expect, it } from 'vitest';
import {
  buildImportPreview,
  detectCsvPreset,
  exportProductsToCsv,
  generateMercadinCsvTemplate,
  parseCsvText,
  parseLocaleMoneyToCents,
  parseLocaleQtyToMilli,
} from '../src/index.js';

describe('parseCsvText', () => {
  it('handles UTF-8 BOM, CRLF, quoted fields, escaped quotes, and embedded newlines', () => {
    const csv =
      '\uFEFFname,sku,notes\r\n' +
      '"Coffee ""Special""",COF-1,"Line 1\nLine 2, with comma"\r\n' +
      'Simple,SMP-1,plain\r\n\r\n';

    const parsed = parseCsvText(csv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['name', 'sku', 'notes']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      name: 'Coffee "Special"',
      sku: 'COF-1',
      notes: 'Line 1\nLine 2, with comma',
    });
    expect(parsed.rows[1]).toEqual({
      name: 'Simple',
      sku: 'SMP-1',
      notes: 'plain',
    });
  });

  it('auto-detects semicolon delimiter even when commas appear inside quoted cells', () => {
    const csv = 'nome;preco;descricao\n"Café, torrado";12,50;"Pacote 500g"\n';
    const parsed = parseCsvText(csv);
    expect(parsed.delimiter).toBe(';');
    expect(parsed.headers).toEqual(['nome', 'preco', 'descricao']);
    expect(parsed.rows).toEqual([
      { nome: 'Café, torrado', preco: '12,50', descricao: 'Pacote 500g' },
    ]);
  });

  it('returns empty structure for blank input', () => {
    expect(parseCsvText('')).toEqual({ delimiter: ',', headers: [], rows: [] });
    expect(parseCsvText('\uFEFF   \r\n')).toEqual({ delimiter: ',', headers: [], rows: [] });
  });
});

describe('locale number parsing', () => {
  it('parseLocaleMoneyToCents parses PT-BR and EN formats and strips currency symbols', () => {
    expect(parseLocaleMoneyToCents('12,50')).toBe(1250);
    expect(parseLocaleMoneyToCents('1.234,50')).toBe(123450);
    expect(parseLocaleMoneyToCents('R$ 1.234,56')).toBe(123456);
    expect(parseLocaleMoneyToCents('R$12,50')).toBe(1250);
    expect(parseLocaleMoneyToCents('12.50')).toBe(1250);
    expect(parseLocaleMoneyToCents('1,234.50')).toBe(123450);
    expect(parseLocaleMoneyToCents('$1,234.56')).toBe(123456);
    expect(parseLocaleMoneyToCents('€ 9,99')).toBe(999);
    expect(parseLocaleMoneyToCents('0')).toBe(0);
    expect(parseLocaleMoneyToCents('-R$ 5,25')).toBe(-525);
    expect(parseLocaleMoneyToCents('')).toBeNull();
    expect(parseLocaleMoneyToCents('abc')).toBeNull();
    expect(parseLocaleMoneyToCents('12,34,56')).toBeNull();
  });

  it('parseLocaleQtyToMilli parses PT-BR and EN quantities to integer milli-units', () => {
    expect(parseLocaleQtyToMilli('10')).toBe(10000);
    expect(parseLocaleQtyToMilli('0,350')).toBe(350);
    expect(parseLocaleQtyToMilli('1,5')).toBe(1500);
    expect(parseLocaleQtyToMilli('1.234,50')).toBe(1234500);
    expect(parseLocaleQtyToMilli('1,234.50')).toBe(1234500);
    expect(parseLocaleQtyToMilli('2.3456')).toBe(2346);
    expect(parseLocaleQtyToMilli('-3,5')).toBe(-3500);
    expect(parseLocaleQtyToMilli('')).toBeNull();
    expect(parseLocaleQtyToMilli('invalid')).toBeNull();
  });
});

describe('detectCsvPreset', () => {
  it('detects Shopify Product CSV', () => {
    const result = detectCsvPreset([
      'Handle',
      'Title',
      'Option1 Name',
      'Option1 Value',
      'Variant SKU',
      'Variant Barcode',
      'Variant Price',
      'Cost per item',
      'Variant Inventory Qty',
      'Image Src',
    ]);
    expect(result.preset).toBe('shopify');
    expect(result.mapping).toEqual({
      name: 'Title',
      sku: 'Variant SKU',
      ean: 'Variant Barcode',
      price: 'Variant Price',
      cost: 'Cost per item',
      stock: 'Variant Inventory Qty',
      unit: null,
      minStock: null,
      isFavorite: null,
      imageUrl: 'Image Src',
    });
  });

  it('detects Mercadin native CSV (PT and EN)', () => {
    const pt = detectCsvPreset([
      'nome',
      'sku',
      'ean',
      'preco',
      'custo',
      'estoque',
      'unidade',
      'estoque_minimo',
      'favorito',
      'imagem',
    ]);
    expect(pt.preset).toBe('mercadin');
    expect(pt.mapping.name).toBe('nome');
    expect(pt.mapping.minStock).toBe('estoque_minimo');

    const en = detectCsvPreset([
      'name',
      'sku',
      'ean',
      'price',
      'cost',
      'stock',
      'unit',
      'min_stock',
      'favorite',
      'image',
    ]);
    expect(en.preset).toBe('mercadin');
    expect(en.mapping.name).toBe('name');
    expect(en.mapping.minStock).toBe('min_stock');
  });

  it('detects generic PT-BR and EN spreadsheets', () => {
    const pt = detectCsvPreset(['Produto', 'Código', 'Código de Barras', 'Valor', 'Qtd']);
    expect(pt.preset).toBe('generic');
    expect(pt.mapping.name).toBe('Produto');
    expect(pt.mapping.sku).toBe('Código');
    expect(pt.mapping.ean).toBe('Código de Barras');
    expect(pt.mapping.price).toBe('Valor');
    expect(pt.mapping.stock).toBe('Qtd');

    const en = detectCsvPreset(['Title', 'Ref', 'GTIN', 'Sale Price', 'Cost', 'Quantity', 'Image']);
    expect(en.preset).toBe('generic');
    expect(en.mapping.name).toBe('Title');
    expect(en.mapping.sku).toBe('Ref');
    expect(en.mapping.ean).toBe('GTIN');
    expect(en.mapping.price).toBe('Sale Price');
    expect(en.mapping.cost).toBe('Cost');
    expect(en.mapping.stock).toBe('Quantity');
    expect(en.mapping.imageUrl).toBe('Image');
  });
});

describe('buildImportPreview', () => {
  it('flattens Shopify multi-variant CSV, ignores Default Title, inherits Title/Image, and skips image-only rows', () => {
    const csv = [
      'Handle,Title,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Variant SKU,Variant Barcode,Variant Price,Cost per item,Variant Inventory Qty,Image Src',
      'camiseta,Camiseta Básica,Tamanho,P,Cor,Preta,CAM-P-PT,\'7890001,79.90,30.00,10,https://cdn.example.com/main.jpg',
      'camiseta,,Tamanho,M,Cor,Preta,CAM-M-PT,7890002,79.90,30.00,5,https://cdn.example.com/m.jpg',
      'camiseta,,Tamanho,G,Cor,Branca,CAM-G-BR,,89.90,35.00,3,',
      'camiseta,,,,,,,,,,,https://cdn.example.com/gallery-2.jpg',
      'cafe,Café em Grão,Title,Default Title,,,CAFE-01,7890099,45.00,20.00,20,https://cdn.example.com/cafe.jpg',
    ].join('\n');

    const parsed = parseCsvText(csv);
    const { preset, mapping } = detectCsvPreset(parsed.headers);
    expect(preset).toBe('shopify');

    const preview = buildImportPreview(parsed, {
      preset,
      mapping,
      existingProducts: [
        { id: 'p-existing-sku', name: 'Old Camiseta', sku: 'cam-m-pt', ean: null },
        { id: 'p-existing-ean', name: 'Old Cafe', sku: null, ean: '7890099' },
      ],
    });

    expect(preview).toHaveLength(4);

    expect(preview[0]).toEqual({
      rowIndex: 1,
      status: 'new',
      data: {
        name: 'Camiseta Básica - P / Preta',
        sku: 'CAM-P-PT',
        ean: '7890001',
        priceCents: 7990,
        costCents: 3000,
        stockMilli: 10000,
        unit: 'un',
        imageUrl: 'https://cdn.example.com/main.jpg',
      },
    });

    // Matched case-insensitively by SKU
    expect(preview[1]).toEqual({
      rowIndex: 2,
      status: 'update',
      matchedProductId: 'p-existing-sku',
      data: {
        name: 'Camiseta Básica - M / Preta',
        sku: 'CAM-M-PT',
        ean: '7890002',
        priceCents: 7990,
        costCents: 3000,
        stockMilli: 5000,
        unit: 'un',
        imageUrl: 'https://cdn.example.com/m.jpg',
      },
    });

    // Inherited Title and Image Src from handle's first row
    expect(preview[2]).toEqual({
      rowIndex: 3,
      status: 'new',
      data: {
        name: 'Camiseta Básica - G / Branca',
        sku: 'CAM-G-BR',
        ean: null,
        priceCents: 8990,
        costCents: 3500,
        stockMilli: 3000,
        unit: 'un',
        imageUrl: 'https://cdn.example.com/main.jpg',
      },
    });

    // Row 4 (image-only extra row) was skipped; row 5 has rowIndex 5 and stripped Default Title
    expect(preview[3]).toEqual({
      rowIndex: 5,
      status: 'update',
      matchedProductId: 'p-existing-ean',
      data: {
        name: 'Café em Grão',
        sku: 'CAFE-01',
        ean: '7890099',
        priceCents: 4500,
        costCents: 2000,
        stockMilli: 20000,
        unit: 'un',
        imageUrl: 'https://cdn.example.com/cafe.jpg',
      },
    });
  });

  it('parses semicolon-delimited PT-BR CSV with comma decimals, BOM, and matches by name', () => {
    const csv =
      '\uFEFFnome;sku;ean;preco;custo;estoque;unidade;estoque_minimo;favorito;imagem\r\n' +
      'Queijo Minas;QJO-1;;R$ 49,90;32,00;2,350;kg;0,500;sim;\r\n' +
      'Água Mineral 500ml;;;2,50;0,90;100;un;20;nao;https://img.test/agua.png\r\n';

    const parsed = parseCsvText(csv);
    expect(parsed.delimiter).toBe(';');

    const { preset, mapping } = detectCsvPreset(parsed.headers);
    expect(preset).toBe('mercadin');

    const preview = buildImportPreview(parsed, {
      preset,
      mapping,
      existingProducts: [{ id: 'p-agua', name: 'água mineral 500ml', sku: null, ean: null }],
    });

    expect(preview).toHaveLength(2);
    expect(preview[0]).toEqual({
      rowIndex: 1,
      status: 'new',
      data: {
        name: 'Queijo Minas',
        sku: 'QJO-1',
        ean: null,
        priceCents: 4990,
        costCents: 3200,
        stockMilli: 2350,
        unit: 'kg',
        minStockMilli: 500,
        isFavorite: true,
      },
    });
    expect(preview[1]).toEqual({
      rowIndex: 2,
      status: 'update',
      matchedProductId: 'p-agua',
      data: {
        name: 'Água Mineral 500ml',
        sku: null,
        ean: null,
        priceCents: 250,
        costCents: 90,
        stockMilli: 100000,
        unit: 'un',
        minStockMilli: 20000,
        isFavorite: false,
        imageUrl: 'https://img.test/agua.png',
      },
    });
  });

  it('reports validation errors for invalid rows without aborting valid rows', () => {
    const csv = [
      'nome,preco,custo,estoque,estoque_minimo',
      ',10.00,5.00,1,0',
      'Missing Price,,5.00,1,0',
      'Bad Price,abc,5.00,1,0',
      'Negative Price,-5.00,2.00,1,0',
      'Negative Cost,10.00,-1.00,1,0',
      'Bad Stock,10.00,5.00,xyz,0',
      'Negative Min Stock,10.00,5.00,1,-2',
      'Valid Product,15.99,8.50,4,1',
    ].join('\n');

    const parsed = parseCsvText(csv);
    const { preset, mapping } = detectCsvPreset(parsed.headers);
    const preview = buildImportPreview(parsed, { preset, mapping });

    expect(preview).toHaveLength(8);
    expect(preview[0].status).toBe('error');
    expect(preview[1].status).toBe('error');
    expect(preview[2].status).toBe('error');
    expect(preview[3].status).toBe('error');
    expect(preview[4].status).toBe('error');
    expect(preview[5].status).toBe('error');
    expect(preview[6].status).toBe('error');
    expect(preview[7]).toEqual({
      rowIndex: 8,
      status: 'new',
      data: {
        name: 'Valid Product',
        priceCents: 1599,
        costCents: 850,
        stockMilli: 4000,
        unit: 'un',
        minStockMilli: 1000,
      },
    });
  });
});

describe('exportProductsToCsv & generateMercadinCsvTemplate round-trip', () => {
  const sampleProducts = [
    {
      name: 'Café "Especial"; Torrado\nEscuro',
      sku: 'CAF-01',
      ean: '7891234567890',
      priceCents: 2490,
      costCents: 1450,
      stockMilli: 15000,
      unit: 'un' as const,
      minStockMilli: 5000,
      isFavorite: true,
      imageUrl: 'https://cdn.example.com/cafe.jpg',
    },
    {
      name: 'Tomate Italiano',
      sku: null,
      ean: null,
      priceCents: 1299,
      costCents: 720,
      stockMilli: 3450,
      unit: 'kg' as const,
      minStockMilli: 1000,
      isFavorite: false,
      imageUrl: null,
    },
  ];

  it('round-trips cleanly with semicolon delimiter (PT-BR default)', () => {
    const exported = exportProductsToCsv(sampleProducts, ';');
    const parsed = parseCsvText(exported);
    expect(parsed.delimiter).toBe(';');

    const { preset, mapping } = detectCsvPreset(parsed.headers);
    expect(preset).toBe('mercadin');

    const preview = buildImportPreview(parsed, { preset, mapping });
    expect(preview).toHaveLength(2);
    expect(preview[0]).toEqual({
      rowIndex: 1,
      status: 'new',
      data: {
        name: 'Café "Especial"; Torrado\nEscuro',
        sku: 'CAF-01',
        ean: '7891234567890',
        priceCents: 2490,
        costCents: 1450,
        stockMilli: 15000,
        unit: 'un',
        minStockMilli: 5000,
        isFavorite: true,
        imageUrl: 'https://cdn.example.com/cafe.jpg',
      },
    });
    expect(preview[1]).toEqual({
      rowIndex: 2,
      status: 'new',
      data: {
        name: 'Tomate Italiano',
        sku: null,
        ean: null,
        priceCents: 1299,
        costCents: 720,
        stockMilli: 3450,
        unit: 'kg',
        minStockMilli: 1000,
        isFavorite: false,
      },
    });
  });

  it('round-trips cleanly with comma delimiter', () => {
    const exported = exportProductsToCsv(sampleProducts, ',');
    const parsed = parseCsvText(exported);
    expect(parsed.delimiter).toBe(',');

    const { preset, mapping } = detectCsvPreset(parsed.headers);
    expect(preset).toBe('mercadin');

    const preview = buildImportPreview(parsed, { preset, mapping });
    expect(preview.every((item) => item.status === 'new')).toBe(true);
    expect(preview[0].data?.priceCents).toBe(2490);
    expect(preview[1].data?.stockMilli).toBe(3450);
  });

  it('generates valid PT and EN Mercadin CSV templates', () => {
    for (const lang of ['pt', 'en'] as const) {
      const template = generateMercadinCsvTemplate(lang);
      const parsed = parseCsvText(template);
      const { preset, mapping } = detectCsvPreset(parsed.headers);
      expect(preset).toBe('mercadin');

      const preview = buildImportPreview(parsed, { preset, mapping });
      expect(preview).toHaveLength(2);
      expect(preview.every((item) => item.status === 'new')).toBe(true);
      expect(preview[0].data?.unit).toBe('un');
      expect(preview[1].data?.unit).toBe('kg');
    }
  });

  it('neutralizes CSV formula injection while keeping negative numeric stock intact', () => {
    const exported = exportProductsToCsv(
      [
        {
          name: "=CMD|' /C calc'!A0",
          sku: '+1+1',
          ean: '@SUM(A1)',
          priceCents: 1000,
          costCents: 500,
          stockMilli: -2500,
          unit: 'kg',
          minStockMilli: 0,
          isFavorite: false,
          imageUrl: null,
        },
      ],
      ';',
    );

    expect(exported).toContain("'=CMD|' /C calc'!A0");
    expect(exported).toContain("'+1+1");
    expect(exported).toContain("'@SUM(A1)");
    expect(exported).toContain(';-2,500;kg;');
  });
});
