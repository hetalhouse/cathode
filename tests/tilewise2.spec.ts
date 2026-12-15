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
    // items (see MENU_ITEMS): Play, Score, Plays, In the news, Rules, Maximize, Reset view, New puzzle, Restart game — 44px rows from the card's top
    const item = (i: number) => [W - 232 + 20 + 80, HEAD - 2 + 8 + i * 44 + 22] as const;
    for (const [i, pg] of [[4, 4], [3, 3], [2, 2], [1, 1]] as const) { await tap(page, ...MENU); await tap(page, ...item(i)); await page.waitForTimeout(400); expect(await T(page).ui(), `item ${i}`).toEqual({ page: pg, popup: null }); }
    await tap(page, ...MENU); await tap(page, ...item(0)); await page.waitForTimeout(400); expect(await T(page).ui()).toEqual({ page: 0, popup: null });
    await tap(page, ...MENU); await tap(page, ...item(7)); expect((await T(page).g()).round, 'New puzzle').toBe(2);
    await tap(page, ...MENU); await tap(page, ...item(8)); expect((await T(page).g()).round, 'Restart game').toBe(1);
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
  test('wide screen: the panel sways slowly side to side, never bobs up and down, with room round it', async ({ page }) => {
    await open(page, 'seed=spike&news=0');                              // float on
    expect(await page.evaluate(() => (window as any).__tilewise2.appMode)).toBe(false);
    const pose = () => page.evaluate(() => { const g = (window as any).__tilewise2.panel.group; return { y: g.position.y, rx: g.rotation.x, ry: g.rotation.y }; });
    const seen = []; for (let i = 0; i < 6; i++) { seen.push(await pose()); await page.waitForTimeout(700); }
    expect(new Set(seen.map((p) => p.y)).size, 'no vertical movement: it does not bob').toBe(1);
    expect(new Set(seen.map((p) => p.rx)).size, 'no nodding').toBe(1);
    expect(new Set(seen.map((p) => p.ry)).size, 'but it does sway').toBeGreaterThan(2);
    expect(Math.max(...seen.map((p) => Math.abs(p.ry))), 'a gentle sway').toBeLessThanOrEqual(0.036);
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

  test.describe('tilewise2: maximize', () => {
    const z = (page: Page) => page.evaluate(() => +(window as any).__tilewise2.stage.camera.position.z.toFixed(2));
    /** the middle of the title bar ON SCREEN, found by asking the stage (the bar's place shifts with the bend) */
    const barPoint = (page: Page) => page.evaluate(() => {
      const s = (window as any).__tilewise2.stage, a = s.clientPointForContent('deck', 180, 0); let first = -1, last = -1;
      for (let y = a.y + 6; y > a.y - 120; y -= 1) { const h = s.pick(a.x - 40, y); if (h && h.part === 'bar' && !h.control) { if (first < 0) first = y; last = y } else if (first >= 0) break }
      return { x: a.x - 40, y: (first + last) / 2 };
    });

    test('the title bar has a □ button; maximizing fills the screen, and again (or Esc) goes back', async ({ page }) => {
      await open(page);
      expect(await page.evaluate(() => (window as any).__tilewise2.panel.controls)).toEqual(['maximize']);
      const start = await z(page);
      await page.evaluate(() => (window as any).__tilewise2.toggleMax()); await page.waitForTimeout(1000);
      expect(await z(page), 'closer: the panel is bigger on screen').toBeLessThan(start - 0.4);
      const fill = await page.evaluate(() => { const s = (window as any).__tilewise2.stage, tl = s.clientPointForContent('deck', 2, 2), br = s.clientPointForContent('deck', 358, 798); return { h: br.y - tl.y, vh: innerHeight }; });
      expect(fill.h / fill.vh, 'it nearly fills the height').toBeGreaterThan(0.85);
      expect(await page.locator('#hud').isHidden(), 'the help text gets out of the way').toBe(true);
      await page.screenshot({ path: 'test-results/t2-maximized.png' });
      await page.evaluate(() => (window as any).__tilewise2.toggleMax()); await page.waitForTimeout(1000);
      expect(await z(page), 'back where it was').toBeCloseTo(start, 1);
      expect(await page.locator('#hud').isVisible(), 'and the help text returns').toBe(true);
      await page.evaluate(() => (window as any).__tilewise2.toggleMax()); await page.waitForTimeout(1000);
      await page.keyboard.press('Escape'); await page.waitForTimeout(1000);
      expect(await z(page), 'Esc goes back too').toBeCloseTo(start, 1);
    });

    test('a double-click on the title bar maximizes (and again restores); so does the menu item', async ({ page }) => {
      await open(page);
      const start = await z(page);
      const b = await barPoint(page); await page.mouse.dblclick(b.x, b.y); await page.waitForTimeout(1100);
      expect(await page.evaluate(() => (window as any).__tilewise2.maxed), 'double-click maximized it').toBe(true); expect(await z(page)).toBeLessThan(start - 0.4);
      const b2 = await barPoint(page); await page.mouse.dblclick(b2.x, b2.y); await page.waitForTimeout(1100);
      expect(await page.evaluate(() => (window as any).__tilewise2.maxed), 'and again restores').toBe(false); expect(await z(page)).toBeCloseTo(start, 1);
      await tap(page, ...MENU); await tap(page, W - 232 + 100, 56 - 2 + 8 + 5 * 44 + 22); await page.waitForTimeout(1100);   // "Maximize"
      expect(await page.evaluate(() => (window as any).__tilewise2.maxed), 'the menu item maximizes').toBe(true);
    });

    test('Reset view always returns to the normal framing', async ({ page }) => {
      await open(page);
      const start = await z(page);
      await page.evaluate(() => (window as any).__tilewise2.toggleMax()); await page.waitForTimeout(900);
      await page.evaluate(() => (window as any).__tilewise2.command('view')); await page.waitForTimeout(1000);
      expect(await page.evaluate(() => (window as any).__tilewise2.maxed)).toBe(false); expect(await z(page)).toBeCloseTo(start, 1);
    });
  });

  test.describe('tilewise2: zoom stays centred', () => {
    const cam = (page: Page) => page.evaluate(() => { const c = (window as any).__tilewise2.stage.camera.position; return { x: +c.x.toFixed(3), y: +c.y.toFixed(3), z: +c.z.toFixed(3) }; });
    const mid = (page: Page) => page.evaluate(() => { const p = (window as any).__tilewise2.stage.clientPointForContent('deck', 180, 400); return { x: p.x, y: p.y, vw: innerWidth, vh: innerHeight }; });
    const wheel = async (page: Page, x: number, y: number, dy: number, n = 5) => { await page.mouse.move(x, y); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(60); } await page.waitForTimeout(500); };

    test('zooming in and back out with the cursor OFF to one side leaves the panel centred', async ({ page }) => {
      await open(page);
      const start = await cam(page);
      await wheel(page, 1150, 120, -200);                                  // the cursor is over the background, top right
      const closer = await cam(page); expect(closer.z, 'it zoomed in').toBeLessThan(start.z - 0.3);
      expect(closer.x, 'still centred sideways while zoomed').toBeCloseTo(start.x, 2); expect(closer.y, 'and vertically').toBeCloseTo(start.y, 2);
      await wheel(page, 1150, 120, 200, 12);                               // and back out
      const back = await cam(page);
      expect(back.x).toBeCloseTo(start.x, 2); expect(back.y).toBeCloseTo(start.y, 2);
      const m = await mid(page); expect(Math.abs(m.x - m.vw / 2), 'the panel is centred on screen').toBeLessThan(6);
    });

    test('the wheel over the panel itself zooms too, and keeps it centred', async ({ page }) => {
      await open(page);
      const start = await cam(page), m0 = await mid(page);
      await wheel(page, m0.x, m0.y - 100, -200, 3);                        // over the board (3 notches: stays inside the zoom limits)
      const closer = await cam(page); expect(closer.z, 'zoomed in over the panel').toBeLessThan(start.z - 0.3);
      expect(closer.x).toBeCloseTo(start.x, 2); expect(closer.y).toBeCloseTo(start.y, 2);
      await wheel(page, m0.x, m0.y - 100, 200, 3);                         // the same notches back out
      const back = await cam(page); expect(back.z, 'and back out').toBeCloseTo(start.z, 0); expect(back.x).toBeCloseTo(start.x, 2); expect(back.y).toBeCloseTo(start.y, 2);
    });

    test('it cannot be zoomed to nothing or flung far away', async ({ page }) => {
      await open(page);
      await page.evaluate(() => { for (let i = 0; i < 60; i++) (window as any).__tilewise2.zoomBy(-300); });
      const near = await page.evaluate(() => { const t = (window as any).__tilewise2, c = t.stage.camera.position, p = t.panel.group.position; return Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z); });
      expect(near).toBeGreaterThanOrEqual(1.29);
      await page.evaluate(() => { for (let i = 0; i < 80; i++) (window as any).__tilewise2.zoomBy(400); });
      const far = await page.evaluate(() => { const t = (window as any).__tilewise2, c = t.stage.camera.position, p = t.panel.group.position; return Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z); });
      expect(far).toBeLessThanOrEqual(14.01);
    });
  });
});
