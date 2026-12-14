import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * Go wall — live online-go.com boards on a flat cathode wall. The tests run on the offline SAMPLE games (?fixture=1) so they never
 * depend on the network; set OGS_LIVE=1 to also run the one test that talks to online-go.com.
 */
async function open(page: Page, qs = 'fixture=1') {
  await page.goto('/gowall.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__gowall);
  await page.waitForTimeout(1800);
}

test.describe('Go wall', () => {
  test('six boards on one flat wall, GL-clean, with stones on them', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    const info = await page.evaluate(() => {
      const w = (window as any).__gowall;
      return {
        panels: w.stage.panels.size,
        flat: [...w.stage.panels.values()].every((p: any) => p.group.position.z === 0 && p.group.rotation.y === 0),
        stones: w.slots.map((s: any) => s.view.game.board.reduce((a: number, v: number) => a + (v ? 1 : 0), 0)),
        sizes: w.slots.map((s: any) => s.view.game.w),
      };
    });
    expect(info.panels).toBe(6);
    expect(info.flat, 'every board on one vertical plane').toBe(true);
    expect(info.stones.every((n: number) => n > 5), JSON.stringify(info.stones)).toBe(true);
    expect(new Set(info.sizes).size, 'a mix of 19/13/9 boards').toBe(3);
    expect((await page.locator('canvas').first().screenshot()).length).toBeGreaterThan(8000);
    await page.screenshot({ path: 'test-results/gowall-wall.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('the Go rules: a corner stone is captured, a group with a liberty is not, passes count as moves', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(() => {
      const { GoGame, fromGameData } = (window as any).__gowall;
      const g = new GoGame(9, 9);
      g.play({ x: 0, y: 1 }, 1); g.play({ x: 0, y: 0 }, 2); g.play({ x: 1, y: 0 }, 1);   // black surrounds the white corner stone
      const corner = g.at(0, 0), blackCaps = g.captures.black;
      const h = new GoGame(9, 9);                                                          // a two-stone white group with one liberty left is NOT captured
      h.play({ x: 1, y: 0 }, 2); h.play({ x: 2, y: 0 }, 2); h.play({ x: 0, y: 0 }, 1); h.play({ x: 1, y: 1 }, 1); h.play({ x: 2, y: 1 }, 1);
      const alive = h.at(1, 0) === 2 && h.at(2, 0) === 2;
      h.play({ x: 3, y: 0 }, 1);                                                           // ...and now it is
      const gone = h.at(1, 0) === 0 && h.at(2, 0) === 0, caps2 = h.captures.black;
      const p = new GoGame(9, 9); p.play({ x: -1, y: -1 }, 1);
      // OGS record: handicap stones in initial_state, white to move first
      const f = fromGameData({ width: 9, height: 9, initial_player: 'white', initial_state: { black: 'cccg', white: '' }, moves: [[4, 4, 0], [5, 4, 0]] });
      return { corner, blackCaps, alive, gone, caps2, pass: p.moveCount, passStones: p.board.reduce((a: number, v: number) => a + v, 0),
        handi: [f.at(2, 2), f.at(2, 6), f.at(4, 4), f.at(5, 4)], toMove: f.toMove, moves: f.moveCount };
    });
    expect(r.corner).toBe(0); expect(r.blackCaps).toBe(1);
    expect(r.alive).toBe(true); expect(r.gone).toBe(true); expect(r.caps2).toBe(2);
    expect(r.pass).toBe(1); expect(r.passStones).toBe(0);
    expect(r.handi).toEqual([1, 1, 2, 1]); expect(r.moves).toBe(2); expect(r.toMove).toBe(2);
  });

  test('sample games keep moving, and the camera zooms to a board and back', async ({ page }) => {
    await open(page);
    const counts = () => page.evaluate(() => (window as any).__gowall.slots.map((s: any) => s.view.game.moveCount));
    const a = await counts(); await page.waitForTimeout(2600); const b = await counts();
    expect(b.some((n: number, i: number) => n > a[i]), 'games advance').toBe(true);
    const z = () => page.evaluate(() => +(window as any).__gowall.stage.camera.position.z.toFixed(2));
    const start = await z();
    await page.evaluate(() => (window as any).__gowall.onControl('g0', 'maximize')); await page.waitForTimeout(1100);
    expect(await z(), 'zoomed to board 1').toBeLessThan(start - 0.5);
    await page.keyboard.press('Escape'); await page.waitForTimeout(1100);
    expect(await z(), 'Esc returns to the same view').toBeCloseTo(start, 1);
    expect(await page.evaluate(() => (window as any).__gowall.stage.panels.get('g1').controls), 'only the □ button').toEqual(['maximize']);
  });

  test('phone portrait: fits, 2 columns, no sideways scroll', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const xs = await page.evaluate(() => [...new Set([...(window as any).__gowall.stage.panels.values()].map((p: any) => +p.group.position.x.toFixed(2)))]);
    expect(xs.length, 'two columns').toBe(2);
    expect(await page.isVisible('#view-wall')).toBe(true);
    await page.screenshot({ path: 'test-results/gowall-phone.png' });
    await ctx.close();
  });

  test('LIVE: boards fill from online-go.com', async ({ page }) => {
    test.skip(!process.env.OGS_LIVE, 'set OGS_LIVE=1 to talk to online-go.com');
    test.setTimeout(60_000);
    await page.goto('/gowall.html');
    await page.waitForFunction(() => (window as any).__gowall?.mode === 'live', null, { timeout: 30_000 });
    await page.waitForFunction(() => (window as any).__gowall.slots.filter((s: any) => s.view.game).length >= 3, null, { timeout: 30_000 });
    const info = await page.evaluate(() => (window as any).__gowall.slots.map((s: any) => ({ id: s.id, n: s.view.game?.w ?? 0, moves: s.view.game?.moveCount ?? 0, who: s.view.black?.name })));
    console.log(JSON.stringify(info));
    expect(info.filter((g: any) => g.n >= 9 && g.moves > 0).length).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: 'test-results/gowall-live.png' });
  });
});
