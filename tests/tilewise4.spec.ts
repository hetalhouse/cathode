import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * tilewise4 — DROP with a briefing (Rules START -> the story PLAY -> the well): the row you type in falls down a 9-row well; a word scores on the row it is in when you press PLAY (+ a drop bonus for rows left);
 * played words stack at the bottom; if the row lands first it locks by itself. The clock is fast-forwarded by calling drop.update() directly
 * (with ?tick=60000 so real time barely counts), so none of this waits on a timer.
 */
const FIXED = 'seed=spike&news=0&curv=0&float=0&tick=60000&skip=1';
async function open(page: Page, qs = FIXED) {
  await page.goto('/tilewise4.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise4);
  await page.waitForTimeout(1500);
}
/** advance the falling clock by `ms` (the page's own loop would only do this while the Play page is showing) */
const fall = (page: Page, ms: number) => page.evaluate((n) => { const d = (window as any).__tilewise4.drop; for (let i = 0; i < n / 100; i++) d.update(100, true); }, ms);
const ROW = 60000;
const st = (page: Page) => page.evaluate(() => {
  const t = (window as any).__tilewise4, d = t.drop, g = t.session.game;
  return { row: d.row, free: d.freeRows, rem: d.remaining, bonus: d.bonus(), falling: d.falling, tickMs: d.tickMs, plays: g.guesses.length, score: g.score, over: g.over, won: g.won, cur: g.cur.length, round: t.session.round, level: g.level, pending: g.pending, words: g.guesses.map((x: any) => x.word), pts: g.guesses.map((x: any) => x.pts) };
});
/** a real word that can be spelled from the rack (not the secret), as tile ids */
const pick = (page: Page, skip = 0) => page.evaluate((n) => {
  const t = (window as any).__tilewise4, g = t.session.game; let seen = 0;
  for (const w of t.rules.VALID) {
    if (w === g.secret) continue; const used = new Set<number>(), ids: number[] = []; let ok = true;
    for (const c of w) { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); if (k < 0) { ok = false; break } used.add(k); ids.push(g.rack[k].id) }
    if (ok && seen++ >= n) return { word: w, ids };
  }
  return null;
}, skip);
const place = (page: Page, ids: number[]) => page.evaluate((a) => { const s = (window as any).__tilewise4.session; a.forEach((id) => s.act({ type: 'tile', id })); }, ids);
const submit = (page: Page) => page.evaluate(() => (window as any).__tilewise4.session.submit());
const firstFive = (page: Page) => page.evaluate(() => (window as any).__tilewise4.session.game.rack.slice(0, 5).map((t: any) => t.id));   // "hzcic": not a word
const scoreIn = (page: Page, word: string, row: number) => page.evaluate(([w, r]) => { const t = (window as any).__tilewise4; return t.rules.scoreWord(w, t.session.game.pm[r as number]); }, [word, row] as [string, number]);

test.describe('tilewise4: the Drop mode', () => {
  test('one panel on the grid, GL-clean, no DOM controls, with a falling well on the Play page', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    expect(await page.evaluate(() => (window as any).__tilewise4.stage.panels.size)).toBe(1);
    expect(await page.evaluate(() => document.querySelectorAll('button, #menu, nav').length)).toBe(0);
    const s = await st(page); expect(s).toMatchObject({ row: 0, free: 9, falling: true, plays: 0 });
    expect((await page.locator('canvas').first().screenshot()).length).toBeGreaterThan(8000);
    await page.screenshot({ path: 'test-results/t4-open.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('tickFor: 3 s a row, 15% faster each round, never below 1.2 s; 0 means the row never falls', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(() => { const f = (window as any).__tilewise4.rules.tickFor; return [f(3000, 0), f(3000, 1), f(3000, 2), f(3000, 9), f(1300, 5), f(0, 0)]; });
    expect(r[0]).toBe(3000); expect(r[1]).toBeCloseTo(2550, 5); expect(r[2]).toBeCloseTo(2167.5, 5);
    expect(r[3], 'the floor').toBe(1200); expect(r[4]).toBe(1200); expect(r[5]).toBe(Infinity);
  });

  test('?tick=0 is practice: the row never falls and there is no drop bonus', async ({ page }) => {
    await open(page, 'seed=spike&news=0&curv=0&float=0&tick=0&skip=1');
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
    const per = await page.evaluate((word) => { const t = (window as any).__tilewise4; return t.session.game.pm.map((_: any, r: number) => t.rules.scoreWord(word, t.session.game.pm[r])); }, w.word);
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
    expect(await page.evaluate(() => (window as any).__tilewise4.deck.popup)).toBe('result');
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
    expect(await page.evaluate(() => (window as any).__tilewise4.session.entries.some((e: any) => /too slow/.test(e.text)))).toBe(true);
    await page.screenshot({ path: 'test-results/t4-too-slow.png' });
  });

  test('the clock only runs while you are looking at the Play page: a pop-up or another page pauses it', async ({ page }) => {
    await open(page, 'seed=spike&news=0&curv=0&float=0&tick=1300&skip=1');
    const prog = () => page.evaluate(() => { const d = (window as any).__tilewise4.drop; return { row: d.row, progress: d.progress }; });
    await page.waitForTimeout(500); const a = await prog(); expect(a.row * 1 + a.progress, 'it is running').toBeGreaterThan(0);
    await page.evaluate(() => (window as any).__tilewise4.deck.open('menu')); const p0 = await prog(); await page.waitForTimeout(1800); const p1 = await prog();
    expect(p1.row).toBe(p0.row); expect(p1.progress, 'paused behind a pop-up').toBeCloseTo(p0.progress, 1);
    await page.evaluate(() => (window as any).__tilewise4.deck.close()); await page.waitForTimeout(700); const p2 = await prog();
    expect(p2.row * 1 + p2.progress, 'running again').toBeGreaterThan(p1.row * 1 + p1.progress);
    await page.evaluate(() => (window as any).__tilewise4.deck.goto(1, true)); const q0 = await prog(); await page.waitForTimeout(1800); const q1 = await prog();
    expect(q1.row).toBe(q0.row); expect(q1.progress, 'paused on the Score page').toBeCloseTo(q0.progress, 1);
  });

  test('a win: the warp, then the result card; PLAY AGAIN is round 2, which falls faster', async ({ page }) => {
    await open(page, FIXED + '&winms=600');
    const t0 = (await st(page)).tickMs;
    const secret = await page.evaluate(() => (window as any).__tilewise4.session.game.secret);
    const ids = await page.evaluate((sec) => { const g = (window as any).__tilewise4.session.game, used = new Set<number>(); return [...sec].map((c: string) => { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); used.add(k); return g.rack[k].id; }); }, secret);
    await place(page, ids); await submit(page); await page.waitForTimeout(300);
    expect((await st(page)).won).toBe(true); expect(await page.evaluate(() => (window as any).__tilewise4.warping)).toBe(true);
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => (window as any).__tilewise4.deck.popup)).toBe('result');
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    expect(await page.evaluate(() => { const d = (window as any).__tilewise4.deck; return { page: d.page, cta: d.cta }; }), 'round 2 opens on the story, waiting for PLAY').toEqual({ page: 3, cta: 'play' });
    const s = await st(page); expect(s).toMatchObject({ round: 2, level: 1, plays: 0, over: false, free: 9, row: 0 });
    expect(s.tickMs, 'round 2 falls 15% faster').toBeCloseTo(t0 * 0.85, 3);
  });

  test('phone: a flat still app; the well is on screen and a tap on the rack places a tile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); await open(page, 'seed=spike&news=0&tick=60000&skip=1');
    const r = await page.evaluate(() => { const t = (window as any).__tilewise4, s = t.stage, tl = s.clientPointForContent('deck', 2, 2), br = s.clientPointForContent('deck', 358, 838), well = s.clientPointForContent('deck', 180, 200); return { appMode: t.appMode, ry: t.panel.group.rotation.y, left: tl.x, right: br.x, h: br.y - tl.y, wellY: well.y }; });
    expect(r.appMode).toBe(true); expect(r.ry).toBe(0); expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(390); expect(r.h / 844).toBeGreaterThan(0.85);
    expect(r.wellY).toBeGreaterThan(0); expect(r.wellY).toBeLessThan(844);
    const p = await page.evaluate(() => (window as any).__tilewise4.stage.clientPointForContent('deck', 8 + 16 + 28, 56 + 508 + 16 + 28));
    await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(150);
    expect((await st(page)).cur, 'a touch tap places a tile').toBe(1);
    await page.screenshot({ path: 'test-results/t4-phone.png' });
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
    for (const i of [1, 2, 3, 4, 0]) { await page.evaluate((n) => (window as any).__tilewise4.deck.goto(n, true), i); expect(await page.evaluate(() => (window as any).__tilewise4.deck.page)).toBe(i); }
    await page.evaluate(() => (window as any).__tilewise4.deck.goto(4, true)); await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/t4-rules.png' });
  });

  test.describe('tilewise4: the flow — Rules (START) → the story (PLAY) → the well', () => {
    const FEED = { news: [
      { story: '<a href="/wiki/Chess">Chess</a> player Javokhir Sindarov defeats Gukesh to win the World Chess Championship.' },
      { story: 'Gadi Eisenkot becomes the prime minister of Israel after a general election.' },
    ] };
    const CE_HTML = '<ul><li>Europe<ul><li>Heavy storm hits the coast, leaving thousands without power across three regions. (Reuters)</li></ul></li></ul>';
    const mock = async (page: Page) => {
      await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FEED) }));
      await page.route('https://en.wikipedia.org/w/api.php**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ parse: { text: CE_HTML } }) }));
    };
    const ui = (page: Page) => page.evaluate(() => { const t = (window as any).__tilewise4; return { page: t.deck.page, cta: t.deck.cta, popup: t.deck.popup, row: t.drop.row, progress: +t.drop.progress.toFixed(3), serial: t.serial, round: t.session.round, story: t.session.story, cur: t.session.game.cur.length }; });
    const clickCta = async (page: Page) => {
      const p = await page.evaluate(() => (window as any).__tilewise4.stage.clientPointForContent('deck', 180, 56 + (840 - 108) - 68 + 26));
      expect(p, 'the button is on screen').not.toBeNull(); await page.mouse.click(p.x, p.y); await page.waitForTimeout(500);
    };
    const winRound = async (page: Page) => {
      const ids = await page.evaluate(() => { const g = (window as any).__tilewise4.session.game, used = new Set<number>(); return [...g.secret].map((c: string) => { const k = g.rack.findIndex((y: any, i: number) => y.ch === c && !used.has(i)); used.add(k); return g.rack[k].id; }); });
      await place(page, ids); await submit(page);
    };

    test('it opens on the Rules page with a START button, and nothing falls or types until you press it', async ({ page }) => {
      await mock(page);
      await page.goto('/tilewise4.html?news=1&curv=0&float=0&tick=1300'); await page.waitForFunction(() => !!(window as any).__tilewise4 && (window as any).__tilewise4.session.stories.length > 0); await page.waitForTimeout(2200);
      expect(await ui(page)).toMatchObject({ page: 4, cta: 'start', popup: null, row: 0 });
      await page.keyboard.type('abc'); expect((await ui(page)).cur, 'typing does nothing on the Rules page').toBe(0);
      await page.screenshot({ path: 'test-results/t4-flow-1-rules.png' });
    });

    test('START shows the News page with the story the word came from; the clock waits for PLAY', async ({ page }) => {
      await mock(page);
      await page.goto('/tilewise4.html?news=1&curv=0&float=0&tick=1300'); await page.waitForFunction(() => !!(window as any).__tilewise4 && (window as any).__tilewise4.session.stories.length > 0); await page.waitForTimeout(1500);
      await clickCta(page); await page.waitForTimeout(400);
      expect(await ui(page)).toMatchObject({ page: 3, cta: 'play' });
      const s = await page.evaluate(() => { const t = (window as any).__tilewise4.session; return { story: t.story, text: t.stories[t.story], secret: t.game.secret }; });
      expect(s.story, 'a headline puzzle').toBeGreaterThanOrEqual(0); expect(s.text.toLowerCase(), 'the word came from that story').toContain(s.secret);
      await page.waitForTimeout(1800);
      expect(await ui(page), 'the story is a pause: the row has not moved').toMatchObject({ page: 3, row: 0, progress: 0 });
      await page.screenshot({ path: 'test-results/t4-flow-2-story.png' });
      await clickCta(page);                                                         // PLAY
      expect(await ui(page)).toMatchObject({ page: 0, cta: null });
      await page.waitForTimeout(1800); expect((await ui(page)).row, 'now the row falls').toBeGreaterThanOrEqual(1);
    });

    test('Enter presses START and then PLAY', async ({ page }) => {
      await open(page, 'seed=spike&news=0&curv=0&float=0&tick=60000');
      expect(await ui(page)).toMatchObject({ page: 4, cta: 'start' });
      await page.keyboard.press('Enter'); await page.waitForTimeout(500); expect(await ui(page)).toMatchObject({ page: 3, cta: 'play' });
      await page.keyboard.press('Enter'); await page.waitForTimeout(500); expect(await ui(page)).toMatchObject({ page: 0, cta: null });
    });

    test('every new round opens on its story again, and waits for PLAY: Play again, New puzzle, Restart, and the rack NEW', async ({ page }) => {
      await mock(page);
      await page.goto('/tilewise4.html?news=1&curv=0&float=0&tick=1300&skip=1&winms=500'); await page.waitForFunction(() => !!(window as any).__tilewise4 && (window as any).__tilewise4.session.stories.length > 0); await page.waitForTimeout(1200);
      expect(await ui(page)).toMatchObject({ page: 0, cta: null, serial: 0 });
      // a win -> the result card -> PLAY AGAIN
      await winRound(page); await page.waitForTimeout(1300);
      expect((await ui(page)).popup).toBe('result');
      await page.keyboard.press('Enter'); await page.waitForTimeout(500);
      expect(await ui(page), 'Play again opens on the story').toMatchObject({ page: 3, cta: 'play', popup: null, serial: 1, round: 2 });
      await page.waitForTimeout(1600); expect((await ui(page)).row, 'the clock waits').toBe(0);
      await clickCta(page); expect(await ui(page)).toMatchObject({ page: 0, cta: null });
      // New puzzle (the menu command)
      await page.evaluate(() => (window as any).__tilewise4.command('new')); await page.waitForTimeout(400);
      expect(await ui(page)).toMatchObject({ page: 3, cta: 'play', serial: 2, round: 3 });
      await clickCta(page);
      // Restart game
      await page.evaluate(() => (window as any).__tilewise4.command('restart')); await page.waitForTimeout(400);
      expect(await ui(page), 'a restart is a new puzzle too').toMatchObject({ page: 3, cta: 'play', serial: 3, round: 1 });
      await clickCta(page);
      // the rack's NEW button (after the round is over)
      await page.evaluate(async () => { const t = (window as any).__tilewise4, g = t.session.game; for (let i = 0; i < 6; i++) { g.cur = g.rack.slice(0, 5).map((x: any) => x.id); t.session.submit(); t.session.submit(); } });
      await page.waitForTimeout(1300); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      await page.evaluate(() => (window as any).__tilewise4.session.submit());             // PLAY on a finished round is NEW
      await page.waitForTimeout(400);
      expect(await ui(page), 'the rack NEW opens on the story').toMatchObject({ page: 3, cta: 'play', serial: 4 });
    });

    test('?skip=1 starts straight on the well; reaching the well by the menu or the dots clears the PLAY button', async ({ page }) => {
      await open(page, 'seed=spike&news=0&curv=0&float=0&tick=60000&skip=1');
      expect(await ui(page)).toMatchObject({ page: 0, cta: null, serial: 0 });
      await page.evaluate(() => (window as any).__tilewise4.command('new')); await page.waitForTimeout(300);
      expect(await ui(page)).toMatchObject({ page: 3, cta: 'play' });
      await page.evaluate(() => (window as any).__tilewise4.deck.goto(0)); await page.waitForTimeout(500);
      expect(await ui(page), 'no stale PLAY button left behind').toMatchObject({ page: 0, cta: null });
    });

    test('the buttons only work on their own pages: START on Rules, PLAY on the story', async ({ page }) => {
      await open(page, 'seed=spike&news=0&curv=0&float=0&tick=60000');
      expect(await ui(page)).toMatchObject({ page: 4, cta: 'start' });
      await page.evaluate(() => (window as any).__tilewise4.deck.goto(3, true)); await page.waitForTimeout(150);
      await clickCta(page); expect(await ui(page), 'START does nothing on the story page').toMatchObject({ page: 3, cta: 'start' });
      await page.evaluate(() => (window as any).__tilewise4.deck.goto(4, true)); await page.waitForTimeout(150);
      await clickCta(page); expect(await ui(page), 'on the Rules page it fires').toMatchObject({ page: 3, cta: 'play' });
      await page.evaluate(() => (window as any).__tilewise4.deck.goto(2, true)); await page.waitForTimeout(150);
      await clickCta(page); expect(await ui(page), 'PLAY does nothing on the Plays page').toMatchObject({ page: 2, cta: 'play' });
    });
  });
});
