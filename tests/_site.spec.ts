import { test, expect } from '@playwright/test';
const boot = async (page: any) => {
  const errors: string[] = []; page.on('pageerror', (e: any) => errors.push(String(e))); page.on('console', (m: any) => { if (m.type() === 'error') errors.push(m.text()); });
  const bad: string[] = []; page.on('response', (r: any) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
  await page.goto(process.env.SITE_URL!);
  await page.waitForFunction(() => !!(window as any).__ws3d, null, { timeout: 30_000 });
  await page.waitForTimeout(2200);
  return { errors, bad };
};
test('desktop: dark default, tab return keeps the start view', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1500, height: 900 });
  const { errors, bad } = await boot(page);
  expect(await page.locator('.demo-bar select').first().inputValue()).toBe('none');
  expect(await page.evaluate(() => (document.querySelector('.demo-bar select') as HTMLSelectElement).selectedOptions[0].textContent!.trim())).toBe('Default (dark)');
  const z = () => page.evaluate(() => +(window as any).__ws3d.stage.getCameraPose().position[2].toFixed(3));
  const first = await z();
  await page.getByRole('button', { name: /^workspace$/i }).click(); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /3D workspace/i }).first().click();
  await page.waitForFunction(() => !!(window as any).__ws3d); await page.waitForTimeout(2500);
  expect(Math.abs((await z()) - first), 'same start view after returning').toBeLessThan(0.02);
  expect(bad, JSON.stringify(bad)).toEqual([]); expect(errors, JSON.stringify(errors)).toEqual([]);
});
test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });
  test('phone layout, dark', async ({ page }) => {
    test.setTimeout(60000); const { errors, bad } = await boot(page);
    expect(await page.locator('.demo-bar select').first().inputValue()).toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(bad, JSON.stringify(bad)).toEqual([]); expect(errors, JSON.stringify(errors)).toEqual([]);
  });
});
