import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * tilewise2: the whole game as ONE vertical panel (pages + pop-ups inside it). Input is real pointer events raycast through the scene, aimed with
 * stage.clientPointForContent. Panel geometry (demo/tilewise2/deck.ts): 360 x 800; header 56, page area 692, bottom bar 52; the board is 476 tall, the rack below it.
 */
const FIXED = 'seed=spike&news=0&curv=0&float=0';
async function open(page: Page, qs = FIXED) {
  await page.goto('/tilewise2.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise2);
  await page.waitForTimeout(1500);
}
const T = (page: Page) => ({
  g: () => page.evaluate(() => { const t = (window as any).__tilewise2, g = t.session.game; return { secret: g.secret, rack: g.rack.map((x: any) => ({ id: x.id, ch: x.ch })), cur: g.cur.length, plays: g.guesses.length, over: g.over, won: g.won, score: g.score, msg: g.message, pending: g.pending, round: t.session.round, level: g.level }; }),
  ui: () => page.evaluate(() => { const d = (window as any).__tilewise2.deck; return { page: d.page, popup: d.popup }; }),
});
async function tap(page: Page, x: number, y: number) {
  const p = await page.evaluate(([cx, cy]) => (window as any).__tilewise2.stage.clientPointForContent('deck', cx, cy), [x, y]);
  expect(p, `(${x},${y}) is on screen`).not.toBeNull();
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(90);
}
const HEAD = 56, PAGE_H = 692, W = 360, BOARD_H = 476;
const rackGeo = (page: Page) => page.evaluate(() => { const n = (window as any).__tilewise2.session.game.rack.length, cols = Math.ceil(n / 2), s = Math.min(56, Math.floor((344 - 32 - (cols - 1) * 8) / cols)); return { cols, s, by: 16 + 2 * s + 8 + 14 }; });
const tile = async (page: Page, i: number) => { const g = await rackGeo(page); return tap(page, 8 + 16 + (i % g.cols) * (g.s + 8) + g.s / 2, HEAD + BOARD_H + 16 + Math.floor(i / g.cols) * (g.s + 8) + g.s / 2); };
const RACKBTN = { play: 0, undo: 1, clear: 2, shuffle: 3, hint: 4 } as const;
const rackBtn = async (page: Page, b: keyof typeof RACKBTN) => { const g = await rackGeo(page); const bw = (344 - 32 - 24) / 5; return tap(page, 8 + 16 + RACKBTN[b] * (bw + 6) + bw / 2, HEAD + BOARD_H + g.by + 18); };
const NEXT = [W - 42, HEAD + PAGE_H + 26] as const, PREV = [42, HEAD + PAGE_H + 26] as const, MENU = [W - 31, 28] as const, CHIP = [80, 28] as const;
const dot = (i: number) => [W / 2 - 5 * 14 + i * 28 + 14, HEAD + PAGE_H + 39] as const;
const playSecret = async (page: Page) => { const g = await T(page).g(); const used = new Set<number>(); for (const ch of g.secret) { const i = g.rack.findIndex((t, k) => t.ch === ch && !used.has(k)); used.add(i); await tile(page, i); } await rackBtn(page, 'play'); };

test.describe('tilewise2: one panel', () => {
  test('the whole app is ONE panel on the grid, GL-clean, with no DOM controls floating over it', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    expect(await page.evaluate(() => (window as any).__tilewise2.stage.panels.size)).toBe(1);
    expect(await page.evaluate(() => document.querySelectorAll('button, #menu, nav').length), 'nothing outside the panel').toBe(0);
    expect((await page.locator('canvas').first().screenshot()).length).toBeGreaterThan(8000);
    expect(await page.evaluate(() => (window as any).__tilewise2.panel.movable), 'pinned').toBe(false);
    await page.screenshot({ path: 'test-results/t2-desktop.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('tapping rack tiles and PLAY on the panel plays a word; the next word goes on the next row', async ({ page }) => {
    await open(page, FIXED + '&decoys=10');
    const w = await page.evaluate(() => { const t = (window as any).__tilewise2, g = t.session.game; for (const x of t.rules.VALID) { if (x === g.secret) continue; const pool = g.rack.map((y: any) => ({ c: y.ch })); const idx: number[] = []; const used = new Set<number>(); let ok = true; for (const c of x) { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); if (k < 0) { ok = false; break } used.add(k); idx.push(k) } if (ok) return { word: x, idx }; } return null; });
    expect(w).not.toBeNull();
    for (const i of w!.idx) await tile(page, i);
    expect((await T(page).g()).cur).toBe(5);
    await rackBtn(page, 'play');
    const s = await T(page).g();
    expect(s.plays).toBe(1); expect(s.score).toBeGreaterThan(0); expect(s.cur).toBe(0);
  });

  test('a word that is not a word: first PLAY rejects, PLAY again plays it as a probe', async ({ page }) => {
    await open(page);
    const g = await T(page).g();
    for (let i = 0; i < 5; i++) await tile(page, i);                  // the first five tiles of this rack are not a word
    await rackBtn(page, 'play');
    let s = await T(page).g(); expect(s.plays).toBe(0); expect(s.msg).toMatch(/isn't a word.*PLAY again/); expect(s.pending).not.toBeNull();
    await rackBtn(page, 'play');
    s = await T(page).g(); expect(s.plays).toBe(1); expect(s.score).toBe(0); expect(g.rack.length).toBeGreaterThan(5);
  });
});

test.describe('tilewise2: pages and pop-ups inside the panel', () => {
  test('◀ ▶ and the dots move between five pages (wrapping); the arrow keys and Esc do too', async ({ page }) => {
    await open(page);
    expect(await T(page).ui()).toEqual({ page: 0, popup: null });
    await tap(page, ...NEXT); await page.waitForTimeout(400); expect((await T(page).ui()).page).toBe(1);
    await tap(page, ...NEXT); await page.waitForTimeout(400); expect((await T(page).ui()).page).toBe(2);
    await tap(page, ...PREV); await page.waitForTimeout(400); expect((await T(page).ui()).page).toBe(1);
    await tap(page, ...PREV); await page.waitForTimeout(400); await tap(page, ...PREV); await page.waitForTimeout(400);
    expect((await T(page).ui()).page, '◀ from Play wraps to the last page (Rules)').toBe(4);
    await tap(page, ...NEXT); await page.waitForTimeout(400); expect((await T(page).ui()).page, '▶ from Rules wraps to Play').toBe(0);
    await tap(page, ...dot(3)); await page.waitForTimeout(400); expect((await T(page).ui()).page, 'a dot jumps straight there').toBe(3);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400); expect((await T(page).ui()).page).toBe(2);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400); expect((await T(page).ui()).page, 'Esc goes home').toBe(0);
    await tap(page, ...CHIP); await page.waitForTimeout(400); expect((await T(page).ui()).page, 'the score chip opens the Score page').toBe(1);
    await page.screenshot({ path: 'test-results/t2-score-page.png' });
  });

  test('the ⋯ menu is a pop-up inside the panel: it opens, reaches every page, restarts, and closes by Esc or tapping outside', async ({ page }) => {
    await open(page);
    await tap(page, ...MENU); expect((await T(page).ui()).popup).toBe('menu');
    await page.keyboard.press('Escape'); expect((await T(page).ui()).popup).toBeNull();
    await tap(page, ...MENU); await tap(page, 60, HEAD + 600); expect((await T(page).ui()).popup, 'a tap outside closes it').toBeNull();
    // items (see MENU_ITEMS): Play, Score, Plays, In the news, Rules, Reset view, New puzzle, Restart game — 44px rows from the card's top
    const item = (i: number) => [W - 232 + 20 + 80, HEAD - 2 + 8 + i * 44 + 22] as const;
    for (const [i, pg] of [[4, 4], [3, 3], [2, 2], [1, 1]] as const) { await tap(page, ...MENU); await tap(page, ...item(i)); await page.waitForTimeout(400); expect(await T(page).ui(), `item ${i}`).toEqual({ page: pg, popup: null }); }
    await tap(page, ...MENU); await tap(page, ...item(0)); await page.waitForTimeout(400); expect(await T(page).ui()).toEqual({ page: 0, popup: null });
    await tap(page, ...MENU); await tap(page, ...item(6)); expect((await T(page).g()).round, 'New puzzle').toBe(2);
    await tap(page, ...MENU); await tap(page, ...item(7)); expect((await T(page).g()).round, 'Restart game').toBe(1);
    await tap(page, ...MENU); await page.waitForTimeout(250); await page.screenshot({ path: 'test-results/t2-menu-popup.png' });
  });

  test('the Score page has NEW PUZZLE and RESTART buttons', async ({ page }) => {
    await open(page);
    await tap(page, ...CHIP); await page.waitForTimeout(400);
    await tap(page, W / 2, HEAD + PAGE_H - 116 + 22);                // NEW PUZZLE
    expect((await T(page).g()).round).toBe(2);
    await tap(page, ...CHIP); await page.waitForTimeout(400);
    await tap(page, W / 2, HEAD + PAGE_H - 60 + 22);                 // RESTART GAME
    expect((await T(page).g()).round).toBe(1);
  });

  test('typing only plays on the Play page and never while a pop-up is open', async ({ page }) => {
    await open(page);
    const g = await T(page).g();
    await tap(page, ...MENU); await page.keyboard.type(g.rack[0].ch); expect((await T(page).g()).cur, 'a pop-up is open').toBe(0);
    await page.keyboard.press('Escape');
    await tap(page, ...NEXT); await page.waitForTimeout(400); await page.keyboard.type(g.rack[0].ch); expect((await T(page).g()).cur, 'not the Play page').toBe(0);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400); await page.keyboard.type(g.rack[0].ch); expect((await T(page).g()).cur, 'the Play page').toBe(1);
  });

  test('a win: warp, then a result pop-up inside the panel; PLAY AGAIN starts the next (harder) round', async ({ page }) => {
    await open(page, FIXED + '&winms=1000');
    await playSecret(page);
    await page.waitForTimeout(400);
    expect((await T(page).g()).won).toBe(true); expect(await page.evaluate(() => (window as any).__tilewise2.warping), 'stars warp while the result shows').toBe(true);
    expect((await T(page).ui()).popup, 'not yet').toBeNull();
    await page.waitForTimeout(1300);
    expect((await T(page).ui()).popup).toBe('result');
    expect(await page.evaluate(() => (window as any).__tilewise2.warping)).toBe(false);
    await page.screenshot({ path: 'test-results/t2-result-popup.png' });
    const again = [W / 2 - 48, 170 + 340 - 64 + 24] as const;           // the PLAY AGAIN button of the result card
    await tap(page, ...again);
    const s = await T(page).g();
    expect(s.round).toBe(2); expect(s.level).toBe(1); expect(s.over).toBe(false); expect((await T(page).ui())).toEqual({ page: 0, popup: null });
  });

  test('a loss: a result pop-up with CLOSE; closing it leaves the answer on the board', async ({ page }) => {
    await open(page, FIXED + '&decoys=10');
    const words = await page.evaluate(() => { const t = (window as any).__tilewise2, g = t.session.game, out: string[] = []; for (const x of t.rules.VALID) { if (x === g.secret) continue; const used = new Set<number>(); let ok = true; for (const c of x) { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); if (k < 0) { ok = false; break } used.add(k) } if (ok) out.push(x); if (out.length >= 6) break } return out; });
    expect(words.length).toBe(6);
    for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await page.waitForTimeout(100); }
    await page.waitForTimeout(1300);
    const s = await T(page).g(); expect(s.over && !s.won).toBe(true);
    expect((await T(page).ui()).popup).toBe('result');
    await tap(page, W - 24 - 16 - 44, 170 + 340 - 64 + 24);            // CLOSE
    expect((await T(page).ui()).popup).toBeNull();
    expect((await T(page).g()).over, 'still the finished round').toBe(true);
  });
});

test.describe('tilewise2: a floating phone on the web, an app on a phone', () => {
  test('wide screen: the panel floats and sways, with room round it', async ({ page }) => {
    await open(page, 'seed=spike&news=0');                              // float on
    expect(await page.evaluate(() => (window as any).__tilewise2.appMode)).toBe(false);
    const pose = () => page.evaluate(() => { const g = (window as any).__tilewise2.panel.group; return { y: g.position.y, ry: g.rotation.y }; });
    const a = await pose(); await page.waitForTimeout(1500); const b = await pose();
    expect(Math.abs(b.y - a.y) + Math.abs(b.ry - a.ry), 'it moves').toBeGreaterThan(0.001);
    expect(Math.abs(b.ry), 'a gentle sway').toBeLessThan(0.08);
    const box = await page.evaluate(() => { const s = (window as any).__tilewise2.stage, tl = s.clientPointForContent('deck', 4, 4), br = s.clientPointForContent('deck', 356, 796); return { w: br.x - tl.x, h: br.y - tl.y, vw: innerWidth, vh: innerHeight }; });
    expect(box.w, 'room round it on the sides').toBeLessThan(box.vw * 0.4); expect(box.h, 'and above and below').toBeLessThan(box.vh * 0.92);
    expect(await page.evaluate(() => !!(window as any).__tilewise2.stage.scene.children.find((c: any) => c.material?.blending === 2)), 'the glow under it').toBe(true);
  });

  test('?float=0 holds it still', async ({ page }) => {
    await open(page, 'seed=spike&news=0&float=0');
    const r = await page.evaluate(() => (window as any).__tilewise2.panel.group.rotation.y); await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).__tilewise2.panel.group.rotation.y)).toBe(r);
  });

  test('phone: it is just an app — flat, still, filling the screen, playable by touch', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); await open(page, 'seed=spike&news=0');
    expect(await page.evaluate(() => (window as any).__tilewise2.appMode)).toBe(true);
    const r = await page.evaluate(() => { const t = (window as any).__tilewise2, s = t.stage, tl = s.clientPointForContent('deck', 2, 2), br = s.clientPointForContent('deck', 358, 798); return { w: br.x - tl.x, h: br.y - tl.y, left: tl.x, right: br.x, top: tl.y, bottom: br.y, curv: t.panel.display.curvature, ry: t.panel.group.rotation.y }; });
    expect(r.curv, 'flat').toBe(0); expect(r.ry, 'still').toBe(0);
    expect(r.w / 390, 'fills the width').toBeGreaterThan(0.8); expect(r.h / 844, 'and the height').toBeGreaterThan(0.85);
    expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(390); expect(r.bottom).toBeLessThanOrEqual(844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const p = await page.evaluate(() => (window as any).__tilewise2.stage.clientPointForContent('deck', 8 + 16 + 28, 56 + 476 + 16 + 28));
    await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(150);
    expect((await T(page).g()).cur, 'a touch tap places a tile').toBe(1);
    await page.screenshot({ path: 'test-results/t2-phone.png' });
    await ctx.close();
  });
});

test.describe('tilewise2: headlines', () => {
  const FEED = { news: [
    { story: '<a href="/wiki/Chess">Chess</a> player Javokhir Sindarov defeats Gukesh to win the World Chess Championship.' },
    { story: 'Gadi Eisenkot becomes the prime minister of Israel after a general election.' },
  ] };
  test('a headline puzzle: the free hint is the blanked headline, and the result pop-up is up after a win', async ({ page }) => {
    await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FEED) }));
    await page.goto('/tilewise2.html?news=1&curv=0&float=0&winms=500');
    await page.waitForFunction(() => !!(window as any).__tilewise2 && (window as any).__tilewise2.session.stories.length > 0, null, { timeout: 8000 });
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => { const t = (window as any).__tilewise2.session; return { clue: t.game.clue, secret: t.game.secret, story: t.story, text: t.stories[t.story] }; });
    expect(s.story).toBeGreaterThanOrEqual(0);
    expect(s.clue).toContain('_____'); expect(s.clue.toLowerCase()).not.toContain(s.secret); expect(s.text.toLowerCase()).toContain(s.secret);
    await playSecret(page); await page.waitForTimeout(1400);
    expect((await T(page).ui()).popup).toBe('result');
    await page.screenshot({ path: 'test-results/t2-result-news.png' });
  });
});
