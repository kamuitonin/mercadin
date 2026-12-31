import { expect, test } from '@playwright/test';

test('app boots without uncaught page errors', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  const response = await page.goto('/');
  expect(response, 'initial document response should exist').not.toBeNull();
  expect(response?.status()).toBe(200);

  const root = page.locator('#root');
  await expect(root).toBeAttached({ timeout: 10_000 });
  await expect
    .poll(async () => (await root.innerHTML()).trim().length, {
      message: '#root should render content after React and sql.js WASM boot',
      timeout: 30_000,
    })
    .toBeGreaterThan(0);

  await expect(root).toBeVisible();
  expect(pageErrors, `unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
