import { expect, test, type Page } from '@playwright/test';

async function goToProductsStock(page: Page) {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav).toBeVisible({ timeout: 30_000 });
  await nav.getByRole('button', { name: 'Produtos & Estoque' }).click();
  await expect(page.getByRole('button', { name: 'Novo Produto' })).toBeVisible();
}

test.describe('Products and stock contract', () => {
  test('creates a new product with SKU and EAN', async ({ page }) => {
    await goToProductsStock(page);

    await page.getByRole('button', { name: 'Novo Produto' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Novo Produto' })).toBeVisible();

    await dialog.locator('label', { hasText: /^Nome$/ }).locator('..').locator('input').fill('Café Especial 250g');
    await dialog.locator('label', { hasText: /Preço \(/ }).locator('..').locator('input').fill('24,90');
    await dialog.locator('label', { hasText: /Custo \(/ }).locator('..').locator('input').fill('15,00');
    await dialog.locator('label', { hasText: /SKU/ }).locator('..').locator('input').fill('CAF-250G');
    await dialog.locator('label', { hasText: /Código de Barras/ }).locator('..').locator('input').fill('7899999000111');

    await dialog.getByRole('button', { name: 'Salvar Produto' }).click();
    await expect(dialog).toBeHidden();

    const row = page.locator('tbody tr', { hasText: 'Café Especial 250g' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('SKU: CAF-250G');
    await expect(row).toContainText('7899999000111');
    await expect(row).toContainText('24,90');
  });

  test('records stock entry with WAC recalculation and creates ledger entry', async ({ page }) => {
    await goToProductsStock(page);

    // Seed: Açúcar Cristal 1kg starts with 4 un at R$ 3,80
    const sugarRow = page.locator('tbody tr', { hasText: 'Açúcar Cristal 1kg' });
    await expect(sugarRow).toContainText('3,80');
    await expect(sugarRow).toContainText('4 un');

    await sugarRow.getByRole('button', { name: 'Entrada' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('heading', { name: 'Entrada de Estoque' })).toBeVisible();

    await modal.getByRole('button', { name: /Quantidade Direta/i }).click();
    await modal.locator('label', { hasText: /Qtd\. \(un\)/ }).locator('..').locator('input').fill('6');
    await modal.locator('label', { hasText: /Valor \(/ }).locator('..').locator('input').fill('4,80');

    // WAC = (4 * 3.80 + 6 * 4.80) / 10 = (15.20 + 28.80) / 10 = 4.40
    await expect(modal).toContainText('+6 un');
    await expect(modal).toContainText('4,40');
    await expect(modal).toContainText('10 un');

    await modal.getByRole('button', { name: 'Confirmar Entrada' }).click();
    await expect(modal).toBeHidden();

    await expect(sugarRow).toContainText('4,40');
    await expect(sugarRow).toContainText('10 un');

    await page.getByRole('button', { name: 'Extrato (Ledger)' }).click();
    const ledgerRow = page
      .locator('tbody tr', { hasText: 'Açúcar Cristal 1kg' })
      .filter({ hasText: 'Entrada' })
      .filter({ hasText: '+6 un' });
    await expect(ledgerRow.first()).toBeVisible();
    await expect(ledgerRow.first()).toContainText('4,80');
  });

  test('imports products via CSV modal', async ({ page }) => {
    await goToProductsStock(page);

    await page.getByRole('button', { name: 'Importar CSV / Shopify' }).click();
    const csvDialog = page.getByRole('dialog');
    await expect(csvDialog.getByRole('heading', { name: 'Importar Produtos via CSV' })).toBeVisible();

    const csvPayload = [
      'name,sku,ean,price,cost,stock,unit,min_stock,is_favorite',
      'Biscoito Integral,BSC-001,7898888111222,7.50,4.20,15,un,5,true',
      'Chá Verde 200g,CHA-002,,12.90,7.00,8,un,3,false',
    ].join('\n');

    await csvDialog.locator('input[type="file"]').setInputFiles({
      name: 'produtos-teste.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvPayload, 'utf-8'),
    });

    await expect(csvDialog).toContainText('Biscoito Integral');
    await expect(csvDialog).toContainText('Chá Verde 200g');
    await expect(csvDialog).toContainText('Novos:');

    await csvDialog.getByRole('button', { name: 'Importar 2 produtos' }).click();
    await expect(csvDialog).toContainText('Importação concluída');
    await expect(csvDialog.getByText('Criados').locator('..')).toContainText('2');

    await csvDialog.getByRole('button', { name: 'Concluir' }).click();
    await expect(csvDialog).toBeHidden();

    await page.getByPlaceholder('Buscar por nome, SKU ou código de barras...').fill('Biscoito Integral');
    const importedRow = page.locator('tbody tr', { hasText: 'Biscoito Integral' });
    await expect(importedRow).toBeVisible();
    await expect(importedRow).toContainText('SKU: BSC-001');
    await expect(importedRow).toContainText('15 un');
  });
});
