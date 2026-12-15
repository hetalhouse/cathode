import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * tilewise3 — DROP: the row you type in falls down a 9-row well; a word scores on the row it is in when you press PLAY (+ a drop bonus for rows left);
 * played words stack at the bottom; if the row lands first it locks by itself. The clock is fast-forwarded by calling drop.update() directly
 * (with ?tick=60000 so real time barely counts), so none of this waits on a timer.
 */
const FIXED = 'seed=spike&news=0&curv=0&float=0&tick=60000';
async function open(page: Page, qs = FIXED) {
  await page.goto('/tilewise3.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise3);
  await page.waitForTimeout(1500);
}
/** advance the falling clock by `ms` (the page's own loop would only do this while the Play page is showing) */
const fall = (page: Page, ms: number) => page.evaluate((n) => { const d = (window as any).__tilewise3.drop; for (let i = 0; i < n / 100; i++) d.update(100, true); }, ms);
const ROW = 60000;
const st = (page: Page) => page.evaluate(() => {
  const t = (window as any).__tilewise3, d = t.drop, g = t.session.game;
  return { row: d.row, free: d.freeRows, rem: d.remaining, bonus: d.bonus(), falling: d.falling, tickMs: d.tickMs, plays: g.guesses.length, score: g.score, over: g.over, won: g.won, cur: g.cur.length, round: t.session.round, level: g.level, pending: g.pending, words: g.guesses.map((x: any) => x.word), pts: g.guesses.map((x: any) => x.pts) };
});
/** a real word that can be spelled from the rack (not the secret), as tile ids */
const pick = (page: Page, skip = 0) => page.evaluate((n) => {
  const t = (window as any).__tilewise3, g = t.session.game; let seen = 0;
  for (const w of t.rules.VALID) {
    if (w === g.secret) continue; const used = new Set<number>(), ids: number[] = []; let ok = true;
    for (const c of w) { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); if (k < 0) { ok = false; break } used.add(k); ids.push(g.rack[k].id) }
    if (ok && seen++ >= n) return { word: w, ids };
  }
  return null;
}, skip);
const place = (page: Page, ids: number[]) => page.evaluate((a) => { const s = (window as any).__tilewise3.session; a.forEach((id) => s.act({ type: 'tile', id })); }, ids);
const submit = (page: Page) => page.evaluate(() => (window as any).__tilewise3.session.submit());
const firstFive = (page: Page) => page.evaluate(() => (window as any).__tilewise3.session.game.rack.slice(0, 5).map((t: any) => t.id));   // "hzcic": not a word
const scoreIn = (page: Page, word: string, row: number) => page.evaluate(([w, r]) => { const t = (window as any).__tilewise3; return t.rules.scoreWord(w, t.session.game.pm[r as number]); }, [word, row] as [string, number]);

test.describe('tilewise3: the Drop mode', () => {
  test('one panel on the grid, GL-clean, no DOM controls, with a falling well on the Play page', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    expect(await page.evaluate(() => (window as any).__tilewise3.stage.panels.size)).toBe(1);
    expect(await page.evaluate(() => document.querySelectorAll('button, #menu, nav').length)).toBe(0);
    const s = await st(page); expect(s).toMatchObject({ row: 0, free: 9, falling: true, plays: 0 });
    expect((await page.locator('canvas').first().screenshot()).length).toBeGreaterThan(8000);
    await page.screenshot({ path: 'test-results/t3-open.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('tickFor: 3 s a row, 15% faster each round, never below 1.2 s; 0 means the row never falls', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(() => { const f = (window as any).__tilewise3.rules.tickFor; return [f(3000, 0), f(3000, 1), f(3000, 2), f(3000, 9), f(1300, 5), f(0, 0)]; });
    expect(r[0]).toBe(3000); expect(r[1]).toBeCloseTo(2550, 5); expect(r[2]).toBeCloseTo(2167.5, 5);
    expect(r[3], 'the floor').toBe(1200); expect(r[4]).toBe(1200); expect(r[5]).toBe(Infinity);
  });

  test('?tick=0 is practice: the row never falls and there is no drop bonus', async ({ page }) => {
    await open(page, 'seed=spike&news=0&curv=0&float=0&tick=0');
    await fall(page, ROW * 3);
    expect(await st(page)).toMatchObject({ row: 0, falling: false, bonus: 0, plays: 0 });
    const w = (await pick(page))!; await place(page, w.ids); await submit(page);
    const s = await st(page);
    expect(s.score, 'row 1 premiums, nothing else').toBe(await scoreIn(page, w.word, 0));
  });

  test('the row falls one row per tick, and the drop bonus is 4 per row still to fall', async ({ page }) => {
    await open(page);
    expect(await st(page)).toMatchObject({ row: 0, rem: 8, bonus: 32 });
    await fall(page, ROW); expect(await st(page)).toMatchObject({ row: 1, rem: 7, bonus: 28 });
    await fall(page, ROW * 3); expect(await st(page)).toMatchObject({ row: 4, rem: 4, bonus: 16 });
    await fall(page, ROW * 4); expect(await st(page), 'it stops falling at the landing row until the clock runs out').toMatchObject({ row: 8, rem: 0, bonus: 0 });
  });

  test('a word scores on the row it is in when you press PLAY, plus the drop bonus', async ({ page }) => {
    await open(page);
    await fall(page, ROW * 3);
    const w = (await pick(page))!; await place(page, w.ids);
    const before = await st(page); expect(before.row).toBe(3);
    await submit(page);
    const s = await st(page);
    const inRow = await scoreIn(page, w.word, 3);
    expect(s.pts[0], 'tile values with row 4\'s premium squares').toBe(inRow);
    expect(s.score, 'plus 4 for each of the 5 rows still to fall').toBe(inRow + 20);
  });

  test('the SAME word is worth different amounts in different rows (the incentive is real)', async ({ page }) => {
    await open(page);
    const w = (await pick(page))!;
    const per = await page.evaluate((word) => { const t = (window as any).__tilewise3; return t.session.game.pm.map((_: any, r: number) => t.rules.scoreWord(word, t.session.game.pm[r])); }, w.word);
    expect(per).toHaveLength(9);
    expect(new Set(per).size, JSON.stringify(per)).toBeGreaterThan(2);
  });

  test('a probe (not a word) earns no drop bonus', async ({ page }) => {
    await open(page);
    await fall(page, ROW * 2); await place(page, await firstFive(page));
    await submit(page); expect((await st(page)).plays, 'asked first').toBe(0);
    await submit(page);
    expect(await st(page)).toMatchObject({ plays: 1, score: 0 });
  });

  test('every play joins the stack: the free rows shrink (9, 8, 7 ...) and the new row starts at the top again', async ({ page }) => {
    await open(page);
    for (const free of [9, 8, 7]) {
      expect(await st(page)).toMatchObject({ free, row: 0 });
      await fall(page, ROW);                                                  // it has fallen a row...
      await place(page, await firstFive(page)); await submit(page); await submit(page);   // ...and a (probe) play stacks
    }
    expect(await st(page)).toMatchObject({ free: 6, row: 0, plays: 3 });
  });

  test('a round ends when the stack is full (6 plays in round 1)', async ({ page }) => {
    await open(page);
    for (let i = 0; i < 6; i++) { await place(page, await firstFive(page)); await submit(page); await submit(page); }
    const s = await st(page); expect(s).toMatchObject({ plays: 6, over: true, won: false, free: 3 });
    await page.waitForTimeout(1300);
    expect(await page.evaluate(() => (window as any).__tilewise3.deck.popup)).toBe('result');
  });

  test('if the row lands with five tiles in it, it plays itself on the landing row (no drop bonus)', async ({ page }) => {
    await open(page);
    const w = (await pick(page))!; await place(page, w.ids);
    await fall(page, ROW * 9);
    const s = await st(page);
    expect(s.plays).toBe(1); expect(s.words[0]).toBe(w.word);
    expect(s.pts[0], 'row 9, the landing row').toBe(await scoreIn(page, w.word, 8)); expect(s.score).toBe(s.pts[0]);
  });

  test('landing with five tiles that are not a word plays them as a probe (0 points), automatically', async ({ page }) => {
    await open(page);
    await place(page, await firstFive(page));
    await fall(page, ROW * 9);
    expect(await st(page)).toMatchObject({ plays: 1, score: 0 });
  });

  test('landing with fewer than five tiles: "too slow", the play is lost, the row is dead, the stack grows', async ({ page }) => {
    await open(page);
    await place(page, (await firstFive(page)).slice(0, 2));
    await fall(page, ROW * 9);
    const s = await st(page);
    expect(s).toMatchObject({ plays: 1, score: 0, free: 8, cur: 0, round: 1 }); expect(s.words[0]).toBe('·····');
    expect(await page.evaluate(() => (window as any).__tilewise3.session.entries.some((e: any) => /too slow/.test(e.text)))).toBe(true);
    await page.screenshot({ path: 'test-results/t3-too-slow.png' });
  });

  test('the clock only runs while you are looking at the Play page: a pop-up or another page pauses it', async ({ page }) => {
    await open(page, 'seed=spike&news=0&curv=0&float=0&tick=1300');
    const prog = () => page.evaluate(() => { const d = (window as any).__tilewise3.drop; return { row: d.row, progress: d.progress }; });
    await page.waitForTimeout(500); const a = await prog(); expect(a.row * 1 + a.progress, 'it is running').toBeGreaterThan(0);
    await page.evaluate(() => (window as any).__tilewise3.deck.open('menu')); const p0 = await prog(); await page.waitForTimeout(1800); const p1 = await prog();
    expect(p1.row).toBe(p0.row); expect(p1.progress, 'paused behind a pop-up').toBeCloseTo(p0.progress, 1);
    await page.evaluate(() => (window as any).__tilewise3.deck.close()); await page.waitForTimeout(700); const p2 = await prog();
    expect(p2.row * 1 + p2.progress, 'running again').toBeGreaterThan(p1.row * 1 + p1.progress);
    await page.evaluate(() => (window as any).__tilewise3.deck.goto(1, true)); const q0 = await prog(); await page.waitForTimeout(1800); const q1 = await prog();
    expect(q1.row).toBe(q0.row); expect(q1.progress, 'paused on the Score page').toBeCloseTo(q0.progress, 1);
  });

  test('a win: the warp, then the result card; PLAY AGAIN is round 2, which falls faster', async ({ page }) => {
    await open(page, FIXED + '&winms=600');
    const t0 = (await st(page)).tickMs;
    const secret = await page.evaluate(() => (window as any).__tilewise3.session.game.secret);
    const ids = await page.evaluate((sec) => { const g = (window as any).__tilewise3.session.game, used = new Set<number>(); return [...sec].map((c: string) => { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); used.add(k); return g.rack[k].id; }); }, secret);
    await place(page, ids); await submit(page); await page.waitForTimeout(300);
    expect((await st(page)).won).toBe(true); expect(await page.evaluate(() => (window as any).__tilewise3.warping)).toBe(true);
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => (window as any).__tilewise3.deck.popup)).toBe('result');
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    const s = await st(page); expect(s).toMatchObject({ round: 2, level: 1, plays: 0, over: false, free: 9, row: 0 });
    expect(s.tickMs, 'round 2 falls 15% faster').toBeCloseTo(t0 * 0.85, 3);
  });

  test('phone: a flat still app; the well is on screen and a tap on the rack places a tile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); await open(page, 'seed=spike&news=0&tick=60000');
    const r = await page.evaluate(() => { const t = (window as any).__tilewise3, s = t.stage, tl = s.clientPointForContent('deck', 2, 2), br = s.clientPointForContent('deck', 358, 838), well = s.clientPointForContent('deck', 180, 200); return { appMode: t.appMode, ry: t.panel.group.rotation.y, left: tl.x, right: br.x, h: br.y - tl.y, wellY: well.y }; });
    expect(r.appMode).toBe(true); expect(r.ry).toBe(0); expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(390); expect(r.h / 844).toBeGreaterThan(0.85);
    expect(r.wellY).toBeGreaterThan(0); expect(r.wellY).toBeLessThan(844);
    const p = await page.evaluate(() => (window as any).__tilewise3.stage.clientPointForContent('deck', 8 + 16 + 28, 56 + 508 + 16 + 28));
    await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(150);
    expect((await st(page)).cur, 'a touch tap places a tile').toBe(1);
    await page.screenshot({ path: 'test-results/t3-phone.png' });
    await ctx.close();
  });

  test('typing and Enter still work (the keyboard plays a word in the falling row)', async ({ page }) => {
    await open(page);
    const w = (await pick(page))!; await fall(page, ROW * 2);
    await page.keyboard.type(w.word); expect((await st(page)).cur).toBe(5);
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    expect(await st(page)).toMatchObject({ plays: 1 });
  });

  test('the five pages are still there (Rules explains the fall)', async ({ page }) => {
    await open(page);
    for (const i of [1, 2, 3, 4, 0]) { await page.evaluate((n) => (window as any).__tilewise3.deck.goto(n, true), i); expect(await page.evaluate(() => (window as any).__tilewise3.deck.page)).toBe(i); }
    await page.evaluate(() => (window as any).__tilewise3.deck.goto(4, true)); await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/t3-rules.png' });
  });
});
