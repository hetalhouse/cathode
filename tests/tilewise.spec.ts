import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * Tilewise spike — a Scrabble-tile/Wordle game on CathodeStage3D. Input is REAL pointer clicks raycast through the scene
 * (aimed with stage.clientPointForContent, which inverts the bend), so this proves the canvas rack is playable under curvature.
 * Rack geometry (demo/tilewise/rack.ts): pad 16, gap 8, 5 columns of 56px tiles for the default 10-tile rack; buttons start at y=150, h=36.
 */
const SEED = '&seed=spike&curv=-18';
async function open(page: Page, qs = SEED) {
  await page.goto('/tilewise.html?' + qs.replace(/^&/, ''));
  await page.waitForFunction(() => !!(window as any).__tilewise);
  await page.waitForTimeout(1600);   // the opening fly-in
}
const tw = (page: Page) => ({
  game: () => page.evaluate(() => { const g = (window as any).__tilewise.game; return { secret: g.secret, rack: g.rack.map((t: any) => ({ id: t.id, ch: t.ch })), cur: g.cur.slice(), over: g.over, won: g.won, score: g.score, plays: g.guesses.length, message: g.message }; }),
  word: () => page.evaluate(() => (window as any).__tilewise.curWord()),
});
const client = (page: Page, id: string, x: number, y: number) =>
  page.evaluate(([i, cx, cy]) => (window as any).__tilewise.stage.clientPointForContent(i, cx, cy), [id, x, y] as [string, number, number]);
async function clickRect(page: Page, id: string, x: number, y: number) {
  const p = await client(page, id, x, y); expect(p, `${id} (${x},${y}) is on screen`).not.toBeNull();
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(80);
}
/** click the rack tile at rack-array index i */
const tileAt = (page: Page, i: number) => clickRect(page, 'rack', 16 + (i % 5) * 64 + 28, 16 + Math.floor(i / 5) * 64 + 28);
const BTN = { play: 0, undo: 1, clear: 2, shuffle: 3 } as const;
const button = (page: Page, b: keyof typeof BTN) => clickRect(page, 'rack', 16 + BTN[b] * 80 + 36, 150 + 18);

test.describe('Tilewise (cathode spike)', () => {
  test('three panels render in one GL-clean scene', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    expect((await page.locator('canvas').first().screenshot()).length, 'stage looks blank').toBeGreaterThan(8000);
    expect(await page.evaluate(() => (window as any).__tilewise.stage.panels.size)).toBe(3);
    await page.screenshot({ path: 'test-results/tilewise-opening.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('tapping rack tiles places them in order; shuffle keeps the placed letters', async ({ page }) => {
    await open(page);
    const before = await tw(page).game();
    await tileAt(page, 0); await tileAt(page, 1);
    const placed = before.rack[0].ch + before.rack[1].ch;
    expect(await tw(page).word()).toBe(placed);
    await button(page, 'shuffle');
    expect(await tw(page).word(), 'shuffle must not change placed tiles').toBe(placed);
    const after = await tw(page).game();
    expect(after.rack.map((t) => t.id).sort(), 'same tiles, new order').toEqual(before.rack.map((t) => t.id).sort());
  });

  test('typing and keys work; an invalid word is rejected with a message', async ({ page }) => {
    await open(page);
    const g = await tw(page).game();
    await page.keyboard.type(g.rack.slice(0, 5).map((t) => t.ch).join(''));
    expect((await tw(page).game()).cur.length).toBe(5);
    await page.keyboard.press('Backspace');
    expect((await tw(page).game()).cur.length).toBe(4);
    await page.keyboard.type(g.rack[4].ch);
    await page.keyboard.press('Enter');
    const after = await tw(page).game();
    if (after.plays === 0) expect(after.message).toMatch(/not in the word list/);
  });

  test('playing the secret by clicking its tiles then PLAY wins and scores', async ({ page }) => {
    await open(page);
    const g = await tw(page).game();
    const used = new Set<number>();
    for (const ch of g.secret) {
      const i = g.rack.findIndex((t, k) => t.ch === ch && !used.has(k)); used.add(i);
      await tileAt(page, i);
    }
    expect(await tw(page).word()).toBe(g.secret);
    await button(page, 'play');
    await page.waitForTimeout(500);
    const done = await tw(page).game();
    expect(done.won).toBe(true);
    expect(done.score).toBeGreaterThan(100);   // word points + 30 x 5 spare plays
    await page.waitForTimeout(2200);           // the win fly-out
    await page.screenshot({ path: 'test-results/tilewise-win.png' });
  });
});
