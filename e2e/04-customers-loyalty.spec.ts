import { expect, test } from '@playwright/test';

test('creates customer with E.164 phone, configures loyalty, and applies loyalty in checkout', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav).toBeVisible({ timeout: 30_000 });

  // 1. Create customer with E.164 phone in Customers screen
  await nav.getByRole('button', { name: 'Clientes' }).click();
  await expect(page.getByRole('heading', { name: 'Clientes & Fidelidade' })).toBeVisible();

  await page.getByRole('button', { name: 'Novo Cliente' }).click();
  const modal = page.locator('form').filter({ hasText: 'Telefone / WhatsApp *' });
  await expect(modal).toBeVisible();

  const countrySelect = modal.getByRole('combobox', { name: 'País / DDI padrão dos telefones' });
  await countrySelect.selectOption('55');
  await modal.locator('input[type="tel"]').fill('11 98765-4321');
  await modal.locator('label', { hasText: /^Nome$/ }).locator('..').locator('input').fill('Ana Souza');
  await modal.locator('label', { hasText: /^E-mail$/ }).locator('..').locator('input').fill('ana@exemplo.com');
  await modal.getByRole('checkbox', { name: /Opt-in WhatsApp/i }).check();

  await modal.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('status')).toContainText('Cliente cadastrado com sucesso!');
  await expect(page.getByRole('heading', { name: 'Ana Souza' })).toBeVisible();
  await expect(page.getByText('+55 11 98765-4321').first()).toBeVisible();
  await expect(page.getByText('Opt-in ativo')).toBeVisible();

  // 2. Enable and configure loyalty program in Admin
  await nav.getByRole('button', { name: 'Admin' }).click();
  const loyaltySection = page.locator('section').filter({ hasText: 'Ativar programa de fidelidade' });
  await expect(loyaltySection).toBeVisible();

  await loyaltySection.getByRole('checkbox', { name: /Ativar programa de fidelidade/i }).check();
  await loyaltySection
    .locator('label', { hasText: /Meta de gasto para 1 brinde/i })
    .locator('..')
    .locator('input')
    .fill('20,00');

  await loyaltySection.getByPlaceholder('Buscar produto no catálogo para adicionar...').fill('Leite Integral');
  await loyaltySection.getByRole('button', { name: /Leite Integral 1L/i }).click();
  await loyaltySection.getByRole('button', { name: 'Salvar Fidelidade' }).click();

  await expect(page.getByRole('status')).toContainText('Configurações de fidelidade salvas!');
  await expect(loyaltySection).toContainText('Programa ativo');

  // 3. Open cash session and sell above threshold to unlock a reward
  await nav.getByRole('button', { name: 'Sessão de Caixa' }).click();
  await page.getByRole('button', { name: 'Abrir Caixa' }).click();
  await expect(page.getByText('Saldo Esperado em Caixa (Dinheiro)')).toBeVisible();

  await nav.getByRole('button', { name: 'Caixa', exact: true }).click();
  await page.getByRole('button', { name: /Arroz Tipo 1 5kg/i }).click();
  await page.getByRole('button', { name: /Finalizar Pagamento/i }).click();

  const payDialog = page.getByRole('dialog', { name: 'Pagamento Misto' });
  await expect(payDialog).toContainText('Cartão Fidelidade');

  await payDialog.getByRole('combobox', { name: 'País / DDI padrão dos telefones' }).selectOption('55');
  await payDialog.locator('input[type="tel"]').fill('11987654321');
  await payDialog.getByRole('button', { name: 'Buscar' }).click();

  await expect(payDialog).toContainText('Ana Souza');
  await expect(payDialog).toContainText('+1 brinde(s) nesta venda!');

  await payDialog.getByRole('button', { name: 'Confirmar Venda' }).click();

  const postSaleDialog = page.getByRole('dialog');
  await expect(postSaleDialog).toContainText('Saldo Fidelidade Atualizado');
  await expect(postSaleDialog).toContainText('Ana Souza');
  await postSaleDialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(postSaleDialog).toBeHidden();
});
