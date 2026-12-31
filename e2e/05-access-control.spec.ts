import { expect, test } from '@playwright/test';

test('enables opt-in auth with PIN, logs out, signs in via PinPad, and checks RBAC matrix & audit log', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav).toBeVisible({ timeout: 30_000 });

  // 1. Navigate to Access Control and enable opt-in auth
  await nav.getByRole('button', { name: 'Acesso' }).click();
  await expect(page.getByRole('heading', { name: 'Ativar controle de acesso' })).toBeVisible();

  await page.getByLabel('Usuário').fill('dono');
  await page.getByLabel('Nome completo').fill('Carlos Owner');
  await page.getByLabel('Senha', { exact: true }).fill('Secret123');
  await page.getByLabel('Confirmar senha').fill('Secret123');
  await page.getByLabel('PIN rápido (opcional)').fill('1357');
  await page.getByRole('button', { name: 'Ativar controle de acesso' }).click();

  // 2. Confirm one-time recovery code
  await expect(page.getByRole('heading', { name: 'Guarde seu código de recuperação' })).toBeVisible();
  await expect(page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)).toBeVisible();
  await page.getByRole('checkbox', { name: /Confirmo que salvei meu código/i }).check();
  await page.getByRole('button', { name: 'Concluir ativação' }).click();

  await expect(page.getByRole('heading', { name: 'Acesso e Auditoria' })).toBeVisible();
  await expect(page.locator('aside')).toContainText('Carlos Owner');

  // 3. Lock / Logout
  await page.getByRole('button', { name: 'Bloquear agora' }).click();
  await expect(page.getByRole('heading', { name: 'Acesso ao Sistema' })).toBeVisible();

  // 4. Sign back in using PinPad (1-3-5-7)
  await page.getByRole('button', { name: /Carlos Owner/i }).click();
  for (const digit of ['1', '3', '5', '7']) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await expect(page.locator('aside')).toContainText('Carlos Owner');

  // 5. Verify RBAC permissions matrix tab
  await nav.getByRole('button', { name: 'Acesso' }).click();
  await page.getByRole('button', { name: 'Permissões' }).click();
  await expect(page.getByRole('heading', { name: 'Matriz de permissões' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Proprietário' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Gerente' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Operador' })).toBeVisible();
  await expect(page.getByText('Registrar vendas')).toBeVisible();

  // 6. Verify immutable audit log tab contains auth.enabled and auth.login_pin
  await page.getByRole('button', { name: 'Auditoria' }).click();
  await expect(page.getByRole('heading', { name: 'Log de auditoria' })).toBeVisible();
  await expect(page.locator('tbody')).toContainText('Acesso ativado');
  await expect(page.locator('tbody')).toContainText('Login (PIN)');
});
