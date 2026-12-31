import { expect, test } from '@playwright/test';

test('opens cash session, records reforço & sangria, closes with difference, and checks daily summary', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav).toBeVisible({ timeout: 30_000 });

  await nav.getByRole('button', { name: 'Sessão de Caixa' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa Fechado' })).toBeVisible();

  // Open with 100,00 float
  await page.locator('label', { hasText: 'Troco Inicial' }).locator('..').locator('input').fill('100,00');
  await page.getByRole('button', { name: 'Abrir Caixa' }).click();

  const expectedCard = page.getByText('Saldo Esperado em Caixa (Dinheiro)').locator('..');
  await expect(expectedCard).toContainText('100,00');

  // Reforço +50,00 -> expected 150,00
  await page.getByRole('button', { name: 'Reforço (Suprimento)' }).click();
  await page.locator('label', { hasText: /Valor \(/ }).locator('..').locator('input').fill('50,00');
  await page.getByPlaceholder('Ex: Pagamento fornecedor de gelo').fill('Troco extra');
  await page.getByRole('button', { name: 'Registrar Reforço' }).click();

  await expect(expectedCard).toContainText('150,00');
  await expect(page.getByText('Troco extra')).toBeVisible();

  // Sangria -30,00 -> expected 120,00
  await page.getByRole('button', { name: 'Sangria (Retirada)' }).click();
  await page.locator('label', { hasText: /Valor \(/ }).locator('..').locator('input').fill('30,00');
  await page.getByPlaceholder('Ex: Pagamento fornecedor de gelo').fill('Pagamento gelo');
  await page.getByRole('button', { name: 'Registrar Sangria' }).click();

  await expect(expectedCard).toContainText('120,00');
  await expect(page.getByText('Pagamento gelo')).toBeVisible();

  // Close with counted 115,00 -> shortage of 5,00
  await page.getByPlaceholder('Informe o total contado na gaveta').fill('115,00');
  await expect(page.getByText('Quebra (falta) em caixa')).toBeVisible();
  await expect(page.getByText('Quebra (falta) em caixa').locator('..')).toContainText('5,00');

  await page.getByRole('button', { name: 'Confirmar Fechamento de Caixa' }).click();

  await expect(page.getByRole('heading', { name: 'Caixa Fechado' })).toBeVisible();
  const historyRow = page.locator('table tbody tr').first();
  await expect(historyRow).toContainText('100,00');
  await expect(historyRow).toContainText('120,00');
  await expect(historyRow).toContainText('115,00');
  await expect(historyRow).toContainText('5,00');

  // Verify Daily Summary screen reflects cash movements and stock alerts
  await nav.getByRole('button', { name: 'Visão do Dia' }).click();
  await expect(page.getByRole('heading', { name: 'Visão do Dia' })).toBeVisible();

  const sangriaRow = page.getByText('Total de Sangrias').locator('..');
  const reforcoRow = page.getByText('Total de Reforços').locator('..');
  await expect(sangriaRow).toContainText('30,00');
  await expect(reforcoRow).toContainText('50,00');

  await expect(page.getByText('Banana Prata')).toBeVisible();
  await expect(page.getByText('Açúcar Cristal 1kg')).toBeVisible();
});
