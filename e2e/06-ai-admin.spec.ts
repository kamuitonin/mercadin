import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const { version: currentVersion } = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'apps/pos/package.json'), 'utf8'),
) as { version: string };

test.describe('AI Entry and Admin contract', () => {
  test('loads deterministic AI fuzzy draft, reviews matches, and commits stock entry', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav).toBeVisible({ timeout: 30_000 });

    await nav.getByRole('button', { name: 'Entrada IA' }).click();
    await expect(page.getByText('O Mercadin funciona 100% offline sem IA')).toBeVisible();

    await page.getByRole('button', { name: 'Carregar Rascunho de Demonstração' }).click();
    await expect(page.getByRole('heading', { name: /Revisão Humana Obrigatória/i })).toBeVisible();

    const reviewTable = page.locator('table');
    await expect(reviewTable).toContainText('Refrigerante Lata 350ml');
    await expect(reviewTable).toContainText('EAN exato');
    await expect(reviewTable).toContainText('Acucar Crist 1kg');
    await expect(reviewTable).toContainText('Nome similar');

    await page.getByRole('button', { name: 'Confirmar Itens Selecionados' }).click();
    await expect(page.getByRole('heading', { name: /Revisão Humana Obrigatória/i })).toBeHidden();

    // Verify ledger received the committed AI stock entries
    await nav.getByRole('button', { name: 'Produtos & Estoque' }).click();
    await page.getByRole('button', { name: 'Extrato (Ledger)' }).click();
    const ledgerTable = page.locator('table');
    await expect(ledgerTable).toContainText('AI entry');
    await expect(ledgerTable).toContainText('+24 un');
    await expect(ledgerTable).toContainText('+10 un');
  });

  test('applies brand theme presets, toggles language pt <-> en, and updates store name', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav).toBeVisible({ timeout: 30_000 });

    await nav.getByRole('button', { name: 'Admin' }).click();
    await expect(page.getByRole('heading', { name: 'Administração da Loja' })).toBeVisible();

    // Update store name
    await page.locator('label', { hasText: 'Nome da Loja' }).locator('..').locator('input').fill('Mercadin Teste E2E');

    // Switch to Amber preset and verify data-brand + CSS var
    await page.getByRole('button', { name: 'Âmbar' }).click();
    const amberState = await page.evaluate(() => ({
      brand: document.documentElement.dataset.brand,
      brand600: getComputedStyle(document.documentElement).getPropertyValue('--brand-600').trim(),
    }));
    expect(amberState.brand).toBe('amber');
    expect(amberState.brand600).toBe('217 119 6');

    // Switch to Blue preset and verify data-brand + CSS var
    await page.getByRole('button', { name: 'Azul' }).click();
    const blueState = await page.evaluate(() => ({
      brand: document.documentElement.dataset.brand,
      brand600: getComputedStyle(document.documentElement).getPropertyValue('--brand-600').trim(),
    }));
    expect(blueState.brand).toBe('blue');
    expect(blueState.brand600).toBe('37 99 235');

    // Save store settings
    await page.getByRole('button', { name: 'Salvar Configurações' }).click();
    await expect(page.getByRole('status')).toContainText('Configurações da loja salvas localmente!');
    await expect(page.locator('aside')).toContainText('Mercadin Teste E2E');

    // Toggle language PT -> EN via sidebar
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
    const navEn = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(navEn.getByRole('button', { name: 'POS', exact: true })).toBeVisible();
    await expect(navEn.getByRole('button', { name: 'Products & Stock' })).toBeVisible();
    await expect(navEn.getByRole('button', { name: 'Daily Overview' })).toBeVisible();

    // Toggle language EN -> PT via sidebar
    await page.getByRole('button', { name: 'PT', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    const navPt = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(navPt.getByRole('button', { name: 'Caixa', exact: true })).toBeVisible();
    await expect(navPt.getByRole('button', { name: 'Produtos & Estoque' })).toBeVisible();
    await expect(navPt.getByRole('button', { name: 'Visão do Dia' })).toBeVisible();
  });

  test('checks for updates opt-in via mocked GitHub Releases API and opens feature request modal', async ({ page }) => {
    await page.route('https://api.github.com/repos/kamuitonin/mercadin/releases/latest', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tag_name: 'v0.2.0',
          name: 'Mercadin 0.2.0',
          html_url: 'https://github.com/kamuitonin/mercadin/releases/tag/v0.2.0',
          body: 'Nova versão com melhorias de desempenho.',
          published_at: '2026-12-31T12:00:00Z',
        }),
      });
    });

    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav).toBeVisible({ timeout: 30_000 });

    // Open Feature Request modal from sidebar
    await page.getByTestId('sidebar-feature-request-btn').click();
    await expect(page.getByTestId('feature-request-modal')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByTestId('feature-request-modal')).toBeHidden();

    // Check for updates manually from Admin
    await nav.getByRole('button', { name: 'Admin' }).click();
    await expect(page.getByTestId('admin-updates-section')).toBeVisible();
    await page.getByTestId('admin-update-optin-checkbox').check();
    await page.getByTestId('admin-check-updates-btn').click();

    await expect(page.getByTestId('update-notifier-modal')).toBeVisible();
    await expect(page.getByTestId('update-prompt-text')).toContainText(`v${currentVersion}`);
    await expect(page.getByTestId('update-prompt-text')).toContainText('v0.2.0');
    await page.getByTestId('update-notifier-modal').getByRole('button', { name: 'Fechar' }).first().click();
    await expect(page.getByTestId('sidebar-update-badge')).toContainText('v0.2.0');
  });
});
