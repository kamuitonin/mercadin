import { expect, test, type Page } from '@playwright/test';

async function waitForPosReady(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByPlaceholder('Buscar produto ou bipar código de barras (Enter)...')).toBeVisible();
  await expect(page.getByRole('button', { name: /Leite Integral 1L/i })).toBeVisible();
}

async function openCashSession(page: Page, openingFloat = '100,00') {
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessão de Caixa' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa Fechado' })).toBeVisible();
  await page.locator('label', { hasText: 'Troco Inicial' }).locator('..').locator('input').fill(openingFloat);
  await page.getByRole('button', { name: 'Abrir Caixa' }).click();
  await expect(page.getByText('Saldo Esperado em Caixa (Dinheiro)')).toBeVisible();
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Caixa', exact: true }).click();
  await expect(page.getByPlaceholder('Buscar produto ou bipar código de barras (Enter)...')).toBeVisible();
}

test.describe('POS contract', () => {
  test('searches product and completes cash unit sale with change calculation', async ({ page }) => {
    await waitForPosReady(page);
    await openCashSession(page);

    const search = page.getByPlaceholder('Buscar produto ou bipar código de barras (Enter)...');
    await search.fill('Leite Integral');

    await expect(page.getByRole('heading', { name: 'Resultados (1)' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Arroz Tipo 1 5kg/i })).toHaveCount(0);

    await page.getByRole('button', { name: /Leite Integral 1L/i }).click();
    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await expect(cartPanel).toContainText('Leite Integral 1L');

    await cartPanel.getByRole('button', { name: '+', exact: true }).click();
    await expect(cartPanel).toContainText('11,98');

    await cartPanel.getByRole('button', { name: /Finalizar Pagamento/i }).click();
    const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
    await expect(payDialog).toBeVisible();

    const receivedInput = payDialog
      .locator('label', { hasText: 'Valor recebido' })
      .locator('..')
      .locator('input');
    await receivedInput.fill('20,00');

    await expect(payDialog).toContainText('Troco');
    await expect(payDialog).toContainText('8,02');

    await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();
    await expect(payDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Venda concluída com sucesso!');
    await expect(cartPanel).toContainText('Toque em um produto ou bipe o código de barras para começar.');
  });

  test('adds weighed product via weight keypad modal and completes sale', async ({ page }) => {
    await waitForPosReady(page);
    await openCashSession(page);

    await page.getByRole('button', { name: /Pão Francês/i }).click();
    const weightDialog = page.getByRole('dialog', { name: 'Pão Francês' });
    await expect(weightDialog).toBeVisible();

    await weightDialog.getByRole('button', { name: '500 g', exact: true }).click();
    await expect(weightDialog).toContainText('9,45');
    await weightDialog.getByRole('button', { name: /Adicionar\s+0[.,]500\s*kg/i }).click();
    await expect(weightDialog).toBeHidden();

    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await expect(cartPanel).toContainText('Pão Francês');
    await expect(cartPanel).toContainText('9,45');

    await cartPanel.getByRole('button', { name: /Finalizar Pagamento/i }).click();
    const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
    await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();

    await expect(payDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Venda concluída com sucesso!');
  });

  test('allows non-blocking sale of zero-stock Banana Prata with warning', async ({ page }) => {
    await waitForPosReady(page);
    await openCashSession(page);

    await page.getByRole('button', { name: /Banana Prata/i }).click();
    const weightDialog = page.getByRole('dialog', { name: 'Banana Prata' });
    await expect(weightDialog).toBeVisible();

    await weightDialog.getByRole('button', { name: '1 kg', exact: true }).click();
    await weightDialog.getByRole('button', { name: /Adicionar\s+1[.,]000\s*kg/i }).click();
    await expect(weightDialog).toBeHidden();

    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await expect(cartPanel).toContainText('Aviso discreto de estoque:');
    await expect(cartPanel).toContainText('Banana Prata ficará zerado/negativo.');
    await expect(cartPanel).toContainText('A venda não é bloqueada.');

    await cartPanel.getByRole('button', { name: /Finalizar Pagamento/i }).click();
    const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
    await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();

    await expect(payDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText(/Venda concluída!.*Banana Prata/i);
  });

  test('completes mixed payment sale with Cash and Pix', async ({ page }) => {
    await waitForPosReady(page);
    await openCashSession(page);

    await page.getByRole('button', { name: /Arroz Tipo 1 5kg/i }).click();
    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await expect(cartPanel).toContainText('28,90');

    await cartPanel.getByRole('button', { name: /Finalizar Pagamento/i }).click();
    const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
    await expect(payDialog).toBeVisible();

    const firstAmount = payDialog.locator('label', { hasText: 'Valor a pagar' }).first().locator('..').locator('input');
    const firstReceived = payDialog.locator('label', { hasText: 'Valor recebido' }).first().locator('..').locator('input');
    await firstAmount.fill('10,00');
    await firstReceived.fill('15,00');

    await payDialog.getByRole('button', { name: 'Pix', exact: true }).first().click();

    const secondAmount = payDialog.locator('label', { hasText: 'Valor a pagar' }).nth(1).locator('..').locator('input');
    await expect(secondAmount).toHaveValue('18,90');
    await expect(payDialog).toContainText('5,00');
    await expect(payDialog.getByText('Falta pagar').locator('..')).toContainText('0,00');

    await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();
    await expect(payDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Venda concluída com sucesso!');

    await page.getByRole('button', { name: /Vendas Recentes/i }).click();
    const drawer = page.getByRole('dialog', { name: 'Vendas Recentes' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: /Concluídas/i }).click();
    await expect(drawer).toContainText('Dinheiro: R$ 10,00');
    await expect(drawer).toContainText('troco R$ 5,00');
    await expect(drawer).toContainText('Pix: R$ 18,90');
  });

  test('saves a pending purchase without opening cash session', async ({ page }) => {
    await waitForPosReady(page);

    await page.getByRole('button', { name: /Feijão Carioca 1kg/i }).click();
    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await cartPanel.getByRole('button', { name: 'Salvar Compra' }).click();

    const savedDialog = page.getByRole('dialog', { name: 'Salvar Compra Pendente' });
    await expect(savedDialog).toBeVisible();

    await savedDialog.getByLabel('Identificação / Apelido').fill('Pedido Mesa 7');
    await savedDialog.getByLabel('Nome do Cliente').fill('Maria Silva');
    await savedDialog.getByLabel('Observações').fill('Entregar às 18h');
    await savedDialog.getByRole('button', { name: 'Salvar Compra' }).click();

    await expect(savedDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Compra salva como pendente');

    await page.getByRole('button', { name: /Vendas Recentes/i }).click();
    const drawer = page.getByRole('dialog', { name: 'Vendas Recentes' });
    await expect(drawer).toContainText('Pendentes (1)');
    await expect(drawer).toContainText('Pedido Mesa 7');
    await expect(drawer).toContainText('Maria Silva');
    await expect(drawer).toContainText('Entregar às 18h');
  });

  test('edits and voids a completed sale from the recent sales drawer', async ({ page }) => {
    await waitForPosReady(page);
    await openCashSession(page);

    await page.getByRole('button', { name: /Leite Integral 1L/i }).click();
    const cartPanel = page.locator('aside').filter({ hasText: 'Carrinho' });
    await cartPanel.getByRole('button', { name: /Finalizar Pagamento/i }).click();
    const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
    await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();
    await expect(payDialog).toBeHidden();

    await page.getByRole('button', { name: /Vendas Recentes/i }).click();
    const drawer = page.getByRole('dialog', { name: 'Vendas Recentes' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: /Concluídas/i }).click();
    await expect(drawer).toContainText('5,99');

    await drawer.getByRole('button', { name: 'Editar' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Editar Venda Concluída' });
    await expect(editDialog).toBeVisible();

    await editDialog.getByRole('button', { name: '+', exact: true }).click();
    await expect(editDialog).toContainText('11,98');

    await expect(
      editDialog.locator('label', { hasText: 'Valor' }).first().locator('..').locator('input'),
    ).toHaveValue('11,98');

    await editDialog.getByRole('button', { name: 'Salvar Alterações' }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Venda atualizada e estoque ajustado no ledger.');
    await expect(drawer).toContainText('11,98');

    await drawer.getByRole('button', { name: 'Estornar Venda' }).click();
    await drawer.getByPlaceholder('Ex: Cliente desistiu da compra').fill('Erro no pedido');
    await drawer.getByRole('button', { name: 'Confirmar Estorno' }).click();

    await expect(page.getByRole('status')).toContainText('Venda estornada e estoque devolvido ao ledger.');
    await expect(drawer).toContainText('Estornada');
    await expect(drawer).toContainText('Motivo do estorno: Erro no pedido');
  });
});
