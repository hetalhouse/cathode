import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * Tilewise spike — a Scrabble-tile/Wordle game on CathodeStage3D. Input is REAL pointer clicks raycast through the scene
 * (aimed with stage.clientPointForContent, which inverts the bend), so this proves the canvas rack is playable under curvature.
 * Rack geometry (demo/tilewise/rack.ts): pad 16, gap 8, 5 columns of 56px tiles for the default 10-tile rack; five buttons start at y=150, h=36.
 */
const SEED = '&seed=spike&curv=-18&skip=1';
async function open(page: Page, qs = SEED) {
  await page.goto('/tilewise.html?' + qs.replace(/^&/, ''));
  await page.waitForFunction(() => !!(window as any).__tilewise);
  await page.waitForTimeout(1600);   // the opening fly-in
}
const tw = (page: Page) => ({
  game: () => page.evaluate(() => { const g = (window as any).__tilewise.game; return { secret: g.secret, rack: g.rack.map((t: any) => ({ id: t.id, ch: t.ch })), cur: g.cur.slice(), over: g.over, won: g.won, score: g.score, plays: g.guesses.length, message: g.message, hints: g.hints, clue: g.clue, reveals: g.reveals.slice() }; }),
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
const BTN = { play: 0, undo: 1, clear: 2, shuffle: 3, hint: 4 } as const;
const button = (page: Page, b: keyof typeof BTN) => clickRect(page, 'rack', 16 + BTN[b] * 63.6 + 28.8, 150 + 18);

test.describe('Tilewise (cathode spike)', () => {
  test('five panels render in one GL-clean scene', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    expect((await page.locator('canvas').first().screenshot()).length, 'stage looks blank').toBeGreaterThan(8000);
    expect(await page.evaluate(() => (window as any).__tilewise.stage.panels.size)).toBe(5);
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

  test('the puzzle starts with a FREE hint; HINT then reveals letters (-20 each, twice) and runs out', async ({ page }) => {
    await open(page);
    const g0 = await tw(page).game();
    expect(g0.clue, 'a free clue from the first move').toBeTruthy();
    expect(g0.clue!.toLowerCase(), 'the clue must not give the word away').not.toContain(g0.secret);
    expect(g0.hints, 'the free hint is not counted or charged').toBe(0);
    expect(g0.score).toBe(0); expect(g0.reveals).toEqual([]);
    await button(page, 'hint');
    const g1 = await tw(page).game();
    expect(g1.hints).toBe(1); expect(g1.reveals.length).toBe(1);
    await button(page, 'hint');
    const g2 = await tw(page).game();
    expect(g2.reveals.length).toBe(2); expect(new Set(g2.reveals).size, 'two different positions').toBe(2);
    await button(page, 'hint');
    expect((await tw(page).game()).message).toMatch(/No more hints/);
  });

  test('the rules panel opens first and START flies to the game', async ({ page }) => {
    await open(page, '&seed=spike&curv=-18');           // no skip: the camera opens on the rules
    expect(await page.evaluate(() => (window as any).__tilewise.stage.panels.get('help').minimized)).toBe(false);
    await page.screenshot({ path: 'test-results/tilewise-rules.png' });
    await clickRect(page, 'help', 172, 740 - 18 - 20);   // START PLAYING
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => (window as any).__tilewise.stage.panels.get('help').minimized), 'the rules stay on the wall').toBe(false);
    await tileAt(page, 0);                               // and the game is playable from there
    expect((await tw(page).game()).cur.length).toBe(1);
    await page.screenshot({ path: 'test-results/tilewise-after-start.png' });
  });

  test('the wall is flat and fixed, and a starfield moves behind it', async ({ page }) => {
    await open(page);
    const wall = await page.evaluate(() => [...(window as any).__tilewise.stage.panels.values()].map((p: any) => ({ z: p.group.position.z, ry: p.group.rotation.y })));
    expect(wall.every((p: any) => p.z === 0 && p.ry === 0), 'every panel on one vertical plane').toBe(true);
    const z = () => page.evaluate(() => { const pts = (window as any).__tilewise.stage.scene.getObjectByName('tilewise-backdrop').children.find((c: any) => c.isPoints); return Array.from(pts.geometry.attributes.position.array.slice(0, 60)).filter((_, i) => i % 3 === 2).map(Number); });
    const a = await z(); await page.waitForTimeout(600); const b = await z();
    expect(b.some((v, i) => v !== a[i]), 'stars drift toward the camera').toBe(true);
    // orbit is disabled: a drag on empty space must not move the camera sideways
    const before = await page.evaluate(() => (window as any).__tilewise.stage.camera.position.x);
    await page.mouse.move(40, 400); await page.mouse.down(); await page.mouse.move(200, 380, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__tilewise.stage.camera.position.x)).toBeCloseTo(before, 3);
    await page.screenshot({ path: 'test-results/tilewise-wall.png' });
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
    await page.screenshot({ path: 'test-results/tilewise-pullback.png' });
  });

  test('zoom to a panel and get back to the original view (double-click / Esc)', async ({ page }) => {
    await open(page);
    const cam = () => page.evaluate(() => { const c = (window as any).__tilewise.stage.camera.position; return { x: c.x, y: c.y, z: c.z }; });
    const start = await cam();
    await page.evaluate(() => (window as any).__tilewise.facePanel('board'));   // = double-clicking the board's title bar
    await page.waitForTimeout(1100);
    const zoomed = await cam();
    expect(zoomed.z, 'flew in').toBeLessThan(start.z - 0.2);
    await page.evaluate(() => (window as any).__tilewise.facePanel('board'));   // double-click again
    await page.waitForTimeout(1100);
    const back = await cam();
    expect(back.z).toBeCloseTo(start.z, 1); expect(back.x).toBeCloseTo(start.x, 1); expect(back.y).toBeCloseTo(start.y, 1);
    // Esc after facing a panel returns to the original view, not the whole wall
    await page.evaluate(() => (window as any).__tilewise.facePanel('rack')); await page.waitForTimeout(1100);
    await page.keyboard.press('Escape'); await page.waitForTimeout(1100);
    expect((await cam()).z).toBeCloseTo(start.z, 1);
  });

  test('phone: fits a 390px screen, a touch tap plays a tile, no sideways scroll, nothing floating over the board', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await open(page);
    const pt = await client(page, 'rack', 44, 44); expect(pt).not.toBeNull();
    await page.touchscreen.tap(pt.x, pt.y); await page.waitForTimeout(200);
    expect((await tw(page).game()).cur.length).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('#views, #view-wall, #view-play, #gostatus').count(), 'nothing floating over the board').toBe(0);
    expect(await page.isVisible('#hud'), 'the hint text is hidden on phones').toBe(false);
    await page.screenshot({ path: 'test-results/tilewise-phone.png' });
    await ctx.close();
  });

  test('title bars have only the □ button; it zooms to a panel and back', async ({ page }) => {
    await open(page);
    const z = () => page.evaluate(() => +(window as any).__tilewise.stage.camera.position.z.toFixed(2));
    for (const id of ['board', 'rack', 'log', 'help']) expect(await page.evaluate((i) => (window as any).__tilewise.stage.panels.get(i).controls, id), `${id}: only □`).toEqual(['maximize']);
    const start = await z();
    await page.evaluate(() => (window as any).__tilewise.onControl('board', 'maximize')); await page.waitForTimeout(1100);
    expect(await z(), 'zoomed in').toBeLessThan(start - 0.2);
    await page.evaluate(() => (window as any).__tilewise.onControl('board', 'maximize')); await page.waitForTimeout(1100);
    expect(await z(), 'back to the previous view').toBeCloseTo(start, 1);
  });
});

// ── today's news → today's words, convex by default, framed panels ───────────────────────────────────────────────────────────────────────────
const FEED = {
  news: [
    { story: '<b><a href="/wiki/Alpha">Explosions</a></b> at an explosives plant in Serbia  kill at least 14 people.' },
    { story: '<a href="/wiki/Chess">Chess</a> player Javokhir Sindarov defeats Gukesh to win the World Chess Championship.' },
    { story: 'Gadi Eisenkot becomes the prime minister of Israel after a general election.' },
  ],
};
async function openNews(page: Page, qs = 'skip=1&news=1') {
  await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FEED) }));
  await page.goto('/tilewise.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise);
  await page.waitForFunction(() => (window as any).__tilewise.stories.length > 0 || /Couldn/.test((window as any).__tilewise.newsStatus), null, { timeout: 8000 });
}

test.describe('Tilewise: words from today\'s news', () => {
  test('the secret word is a real word taken from a headline, and the panel knows which one', async ({ page }) => {
    await openNews(page);
    const s = await page.evaluate(() => { const t = (window as any).__tilewise; return { secret: t.game.secret, story: t.story, stories: t.stories, pool: t.pool.map((c: any) => c.word) }; });
    expect(s.stories).toHaveLength(3);
    expect(s.stories[0], 'HTML stripped and double spaces collapsed').toBe('Explosions at an explosives plant in Serbia kill at least 14 people.');
    expect(s.story).toBeGreaterThanOrEqual(0);
    expect(s.stories[s.story].toLowerCase(), 'the secret really is in that headline').toMatch(new RegExp(`\\b${s.secret}\\b`));
    expect(s.pool).toContain(s.secret);
    expect(s.secret).toMatch(/^[a-z]{5}$/);
    expect(s.pool, 'function words never become the answer').not.toContain('least');
  });

  test('the free hint IS the headline with the word blanked, so it maps to the story', async ({ page }) => {
    await openNews(page);
    const s = await page.evaluate(() => { const t = (window as any).__tilewise; return { clue: t.game.clue, secret: t.game.secret, story: t.stories[t.story], want: t.rules.headlineHint(t.stories[t.story], t.game.secret) }; });
    expect(s.clue).toBe(s.want);
    expect(s.clue, 'the word is blanked').toContain('_____'); expect(s.clue.toLowerCase(), 'and not given away').not.toContain(s.secret);
    expect(s.clue.length, 'short enough for the board').toBeLessThanOrEqual(44);
    expect(s.story.replace(/[…]/g, ''), 'the snippet comes straight from the headline').toContain(s.clue.replace(/…/g, '').replace('_____', s.secret).split(s.secret)[0].trim());
    for (let i = 0; i < 4; i++) {                                    // every word NEW brings keeps its own headline's hint
      await page.evaluate(() => (window as any).__tilewise.newPuzzle());
      const n = await page.evaluate(() => { const t = (window as any).__tilewise; return { clue: t.game.clue, secret: t.game.secret, story: t.stories[t.story] }; });
      expect(n.clue).toContain('_____'); expect(n.clue.toLowerCase()).not.toContain(n.secret); expect(n.story.toLowerCase()).toContain(n.secret);
    }
  });

  test('headlineHint: a window of the headline around the word, whole words, blanked', async ({ page }) => {
    await openNews(page);
    const r = await page.evaluate(() => {
      const h = (window as any).__tilewise.rules.headlineHint;
      return [
        h('Javokhir Sindarov defeats Gukesh Dommaraju to win the World Chess Championship.', 'chess'),
        h('Chess player wins.', 'chess'),
        h('Gadi Eisenkot becomes the prime minister of Israel following a general election and the formation of a coalition government.', 'prime'),
        h('No such word here at all.', 'chess'),
      ];
    });
    expect(r[0]).toBe('…win the World _____ Championship.');
    expect(r[1]).toBe('_____ player wins.');
    expect(r[2]).toMatch(/^…/); expect(r[2]).toMatch(/…$/); expect(r[2]).toContain('the _____ minister'); expect(r[2].length).toBeLessThanOrEqual(44);
    expect(r[3], 'no match, no hint').toBe('');
  });

  test('the rack holds the secret word\'s letters', async ({ page }) => {
    await openNews(page);
    const ok = await page.evaluate(() => { const g = (window as any).__tilewise.game; const have = g.rack.map((t: any) => t.ch); return [...g.secret].every((c: string) => { const i = have.indexOf(c); if (i < 0) return false; have.splice(i, 1); return true; }); });
    expect(ok).toBe(true);
  });

  test('NEW cycles through the day\'s other headline words', async ({ page }) => {
    await openNews(page);
    const first = await page.evaluate(() => (window as any).__tilewise.game.secret);
    const seen = new Set<string>([first]);
    for (let i = 0; i < 4; i++) { await page.evaluate(() => (window as any).__tilewise.newPuzzle()); seen.add(await page.evaluate(() => (window as any).__tilewise.game.secret)); }
    const pool = await page.evaluate(() => (window as any).__tilewise.pool.map((c: any) => c.word));
    expect(seen.size).toBeGreaterThan(1);
    for (const w of seen) expect(pool).toContain(w);
  });

  test('when the headlines cannot be fetched the game still works (word-list fallback)', async ({ page }) => {
    await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', (r) => r.abort());
    await page.goto('/tilewise.html?skip=1&news=1');
    await page.waitForFunction(() => /Couldn/.test((window as any).__tilewise?.newsStatus ?? ''), null, { timeout: 8000 });
    const s = await page.evaluate(() => { const t = (window as any).__tilewise; return { story: t.story, secret: t.game.secret, stories: t.stories.length }; });
    expect(s.story).toBe(-1);
    expect(s.stories).toBe(0);
    expect(s.secret).toMatch(/^[a-z]{5}$/);
  });

  test('a fixed ?seed= puzzle never touches the network', async ({ page }) => {
    let hits = 0;
    await page.route('https://en.wikipedia.org/**', (r) => { hits++; return r.abort(); });
    await open(page);
    expect(hits).toBe(0);
    expect(await page.evaluate(() => (window as any).__tilewise.story)).toBe(-1);
  });

  test('a puzzle started before the feed answers is not yanked away mid-play', async ({ page }) => {
    await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', async (r) => { await new Promise((res) => setTimeout(res, 1500)); await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FEED) }); });
    await page.goto('/tilewise.html?skip=1&news=1');
    await page.waitForFunction(() => !!(window as any).__tilewise);
    const secret = await page.evaluate(() => { const t = (window as any).__tilewise; t.onAction({ type: 'tile', id: t.game.rack[0].id }); return t.game.secret; });
    await page.waitForFunction(() => (window as any).__tilewise.stories.length > 0, null, { timeout: 8000 });
    expect(await page.evaluate(() => (window as any).__tilewise.game.secret), 'tile already picked: keep this puzzle').toBe(secret);
  });
});

test.describe('Tilewise: look', () => {
  test('the default look is convex (a bulging CRT), and ?curv= still overrides it', async ({ page }) => {
    await open(page, 'seed=spike&skip=1');
    const cur = await page.evaluate(() => [...(window as any).__tilewise.stage.panels.values()].map((p: any) => p.display.curvature));
    expect(cur).toHaveLength(5);
    expect(cur.every((c: number) => c > 0), JSON.stringify(cur)).toBe(true);
    await open(page, 'seed=spike&skip=1&curv=-12');
    expect(await page.evaluate(() => (window as any).__tilewise.stage.panels.get('board').display.curvature)).toBe(-12);
  });

  test('every panel has a border frame around bar + body, and it stays through folding', async ({ page }) => {
    await open(page, 'seed=spike&skip=1');
    const frames = () => page.evaluate(() => [...(window as any).__tilewise.stage.panels.values()].map((p: any) => ({ has: !!p.frame, h: p.frame ? p.frame.children[2].scale.y : 0 })));
    const before = await frames();
    expect(before.every((f: any) => f.has)).toBe(true);
    await page.evaluate(() => (window as any).__tilewise.stage.setPanelMinimized('board', true));   // the – button is gone, the stage API is not
    const after = await frames();
    const board = (await page.evaluate(() => [...(window as any).__tilewise.stage.panels.keys()])).indexOf('board');
    expect(after[board].h, 'a folded panel is framed around just its bar').toBeLessThan(before[board].h / 4);
  });

  test.describe('Tilewise: premium squares', () => {
    test('premiums are scattered at random over the whole 6x5 board, repeatably per puzzle', async ({ page }) => {
      await open(page, 'seed=spike&skip=1&news=0');
      const r = await page.evaluate(() => {
        const { newGame } = (window as any).__tilewise.rules;
        const a = newGame('alpha').pm, a2 = newGame('alpha').pm, b = newGame('bravo').pm;
        const flat = (m: any[][]) => m.flat().filter(Boolean).length;
        const counts = Array.from({ length: 200 }, (_, i) => newGame('s' + i).pm);
        return {
          rows: a.length, cols: a.map((x: any[]) => x.length), same: JSON.stringify(a) === JSON.stringify(a2), differs: JSON.stringify(a) !== JSON.stringify(b),
          rowsAllIdentical: a.every((x: any[]) => JSON.stringify(x) === JSON.stringify(a[0])),
          maxDW: Math.max(...counts.flatMap((m: any[][]) => m.map((row) => row.filter((v) => v === 'DW').length))),
          density: counts.reduce((n: number, m: any[][]) => n + flat(m), 0) / (200 * 30),
          kinds: [...new Set(counts.flatMap((m: any[][]) => m.flat()))].sort(),
          colsVary: Array.from({ length: 5 }, (_, c) => new Set(counts.map((m: any[][]) => m[0][c])).size),
        };
      });
      expect(r.rows).toBe(6); expect(r.cols).toEqual([5, 5, 5, 5, 5, 5]);
      expect(r.same, 'same puzzle, same layout').toBe(true); expect(r.differs, 'another puzzle, another layout').toBe(true);
      expect(r.rowsAllIdentical, 'rows are not copies of one pattern').toBe(false);
      expect(r.maxDW, 'never two DW in one row').toBeLessThanOrEqual(1);
      expect(r.density).toBeGreaterThan(0.3); expect(r.density).toBeLessThan(0.5);
      expect(r.kinds).toEqual(expect.arrayContaining(['DL', 'DW', 'TL']));
      expect(r.colsVary.every((n: number) => n >= 3), 'any column can hold any premium').toBe(true);
    });

    test('a play scores on the premium squares of the row it is played on', async ({ page }) => {
      await open(page, 'seed=spike&skip=1&news=0');
      expect(await page.evaluate(() => (window as any).__tilewise.rules.scoreWord('crane', ['DL', null, 'TL', null, 'DW']))).toBe(24);   // (3x2 + 1 + 1x3 + 1 + 1) x 2
      const words = await page.evaluate(() => {
        const t = (window as any).__tilewise, g = t.game, out: string[] = [];
        for (const w of t.rules.VALID) { if (w === g.secret) continue; const pool = g.rack.map((x: any) => x.ch); let ok = true; for (const c of w) { const i = pool.indexOf(c); if (i < 0) { ok = false; break } pool.splice(i, 1) } if (ok) out.push(w); if (out.length >= 3) break }
        return out;
      });
      expect(words.length).toBe(3);
      for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await page.waitForTimeout(120); }
      const res = await page.evaluate(() => { const t = (window as any).__tilewise, g = t.game; return g.guesses.map((gu: any, row: number) => ({ got: gu.pts, want: t.rules.scoreWord(gu.word, g.pm[row]) })); });
      expect(res.length).toBeGreaterThanOrEqual(2);
      for (const r of res) expect(r.got).toBe(r.want);
    });
  });


  test.describe('Tilewise: end of a round', () => {
    const cam = (page: Page) => page.evaluate(() => { const c = (window as any).__tilewise.stage.camera.position; return { x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2) }; });
    const clickSecret = async (page: Page) => {
      const g = await tw(page).game(); const used = new Set<number>();
      for (const ch of g.secret) { const i = g.rack.findIndex((t, k) => t.ch === ch && !used.has(k)); used.add(i); await tileAt(page, i); }
      await button(page, 'play');
    };

    test('a win: stars warp forward, then the camera is at Play View and a NEW puzzle is up', async ({ page }) => {
      await open(page, '&seed=spike&curv=-18&skip=1&winms=1500');
      const play = await cam(page); const first = await tw(page).game();
      await page.evaluate(() => (window as any).__tilewise.facePanel('board')); await page.waitForTimeout(1000);   // the player had zoomed in on a panel
      expect((await cam(page)).z).toBeLessThan(play.z - 0.2);
      await page.evaluate(() => (window as any).__tilewise.goBack()); await page.waitForTimeout(900);
      await clickSecret(page);
      await page.waitForTimeout(400);
      expect((await tw(page).game()).won).toBe(true);
      expect(await page.evaluate(() => (window as any).__tilewise.warping), 'warp speed while the result shows').toBe(true);
      await page.waitForTimeout(2600);   // 1.5 s of warp, then the next puzzle
      const next = await tw(page).game();
      expect(next.over, 'a fresh puzzle').toBe(false); expect(next.plays).toBe(0); expect(next.cur).toEqual([]);
      expect(await page.evaluate(() => (window as any).__tilewise.round)).toBe(2);
      expect(await page.evaluate(() => (window as any).__tilewise.warping), 'warp has settled').toBe(false);
      const end = await cam(page);
      expect(end.z, 'back at Play View, not pulled out to the whole wall').toBeCloseTo(play.z, 1); expect(end.y).toBeCloseTo(play.y, 1);
      expect(first.secret === next.secret && first.rack.map((t) => t.ch).join('') === next.rack.map((t) => t.ch).join(''), 'a different puzzle').toBe(false);
      // a second round can be played straight away
      await clickSecret(page); await page.waitForTimeout(400);
      expect((await tw(page).game()).won, 'round 2 is winnable').toBe(true);
    });

    test('pressing NEW during the win does not start a second puzzle', async ({ page }) => {
      await open(page, '&seed=spike&curv=-18&skip=1&winms=1500');
      await clickSecret(page); await page.waitForTimeout(300);
      await button(page, 'play');                       // NEW, before the timer
      await page.waitForTimeout(2200);
      expect(await page.evaluate(() => (window as any).__tilewise.round), 'exactly one new puzzle').toBe(2);
    });

    test('a loss: back to Play View, the answer stays up and no new puzzle starts by itself', async ({ page }) => {
      await open(page, '&seed=spike&curv=-18&skip=1&winms=1500&decoys=10');
      const play = await cam(page);
      const words = await page.evaluate(() => {
        const t = (window as any).__tilewise, g = t.game, out: string[] = [];
        for (const w of t.rules.VALID) { if (w === g.secret) continue; const pool = g.rack.map((x: any) => x.ch); let ok = true; for (const c of w) { const i = pool.indexOf(c); if (i < 0) { ok = false; break } pool.splice(i, 1) } if (ok) out.push(w); if (out.length >= 6) break }
        return out;
      });
      expect(words.length).toBe(6);
      await page.evaluate(() => (window as any).__tilewise.facePanel('log'));   // zoomed in on a panel when the round ends
      for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await page.waitForTimeout(100); }
      await page.waitForTimeout(2600);
      const g = await tw(page).game();
      expect(g.over && !g.won).toBe(true); expect(g.message).toMatch(/Out of plays/);
      expect(await page.evaluate(() => (window as any).__tilewise.round), 'no automatic new puzzle after a loss').toBe(1);
      const end = await cam(page); expect(end.z).toBeCloseTo(play.z, 1);
    });
  });

  test.describe('Tilewise: the menu', () => {
    const pick = async (page: Page, label: string) => { await page.click('#menu-btn'); await page.getByRole('menuitem', { name: new RegExp('^' + label) }).click(); };
    const inView = (page: Page, id: string) => page.evaluate((i) => { const p = (window as any).__tilewise.stage.clientPointForContent(i, 170, 120); return !!p && p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight; }, id);

    test('a Menu button in the top-right corner opens a list of five actions; Esc closes it', async ({ page }) => {
      await open(page);
      const b = (await page.locator('#menu-btn').boundingBox())!;
      expect(b.x + b.width, 'right edge').toBeGreaterThan(1280 - 24); expect(b.y, 'top edge').toBeLessThan(24);
      await page.click('#menu-btn');
      await expect(page.getByRole('menuitem')).toHaveCount(5);
      expect(await page.locator('#menu-btn').getAttribute('aria-expanded')).toBe('true');
      await page.keyboard.press('Escape');
      await expect(page.locator('#menu-list')).toBeHidden();
      expect(await page.locator('#menu-btn').getAttribute('aria-expanded')).toBe('false');
      await page.click('#menu-btn'); await page.mouse.click(600, 400);          // clicking away closes it too
      await expect(page.locator('#menu-list')).toBeHidden();
    });

    test('Play view and Whole wall move the camera (on a phone the whole wall shows every panel)', async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage(); await open(page);
      expect(await inView(page, 'help'), 'the rules are off to the side in Play View').toBe(false);
      await pick(page, 'Whole wall'); await page.waitForTimeout(1300);
      for (const id of ['board', 'rack', 'help', 'log', 'news']) expect(await inView(page, id), `${id} is on screen in the whole wall`).toBe(true);
      await pick(page, 'Play view'); await page.waitForTimeout(1300);
      expect(await inView(page, 'help')).toBe(false); expect(await inView(page, 'board')).toBe(true);
      await pick(page, 'Rules'); await page.waitForTimeout(1300);
      expect(await inView(page, 'help'), 'the rules panel is in view').toBe(true);
      // the corner button stays clear of the board (including its title bar) on a phone
      const mb = (await page.locator('#menu-btn').boundingBox())!;
      await pick(page, 'Play view'); await page.waitForTimeout(1300);
      const geo = await page.evaluate(() => { const s = (window as any).__tilewise.stage, a = s.clientPointForContent('board', 172, 0), c = s.clientPointForContent('board', 172, 100); return { top: a.y, per100: c.y - a.y }; });
      const barTop = geo.top - 28 * (geo.per100 / 100);          // the title bar is 28 content-px tall
      expect(mb.y + mb.height, `the Menu button (bottom ${mb.y + mb.height}) must end above the board's title bar (top ${barTop.toFixed(0)})`).toBeLessThanOrEqual(barTop + 1);
      await page.click('#menu-btn');
      const lb = (await page.locator('#menu-list').boundingBox())!;
      expect(lb.x).toBeGreaterThanOrEqual(0); expect(lb.x + lb.width).toBeLessThanOrEqual(390);
      await page.screenshot({ path: 'test-results/tilewise-menu-phone.png' });
      await ctx.close();
    });

    test('Play view brings you back from a zoomed-in panel', async ({ page }) => {
      await open(page);
      const z = () => page.evaluate(() => +(window as any).__tilewise.stage.camera.position.z.toFixed(2));
      const start = await z();
      await page.evaluate(() => (window as any).__tilewise.facePanel('board')); await page.waitForTimeout(1000);
      expect(await z()).toBeLessThan(start - 0.2);
      await pick(page, 'Play view'); await page.waitForTimeout(1000);
      expect(await z()).toBeCloseTo(start, 1);
    });

    test('New puzzle starts another one (keeps the log); Restart game wipes the log and starts round 1', async ({ page }) => {
      await open(page, '&seed=spike&curv=-18&skip=1&decoys=10');
      const words = await page.evaluate(() => { const t = (window as any).__tilewise, g = t.game; for (const w of t.rules.VALID) { if (w === g.secret) continue; const pool = g.rack.map((x: any) => x.ch); let ok = true; for (const c of w) { const i = pool.indexOf(c); if (i < 0) { ok = false; break } pool.splice(i, 1) } if (ok) return w } return '' });
      await page.keyboard.type(words); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      const len = () => page.evaluate(() => (window as any).__tilewise.entries.length), round = () => page.evaluate(() => (window as any).__tilewise.round);
      expect(await len()).toBe(1); expect(await round()).toBe(1);
      await pick(page, 'New puzzle');
      expect(await round()).toBe(2); expect((await tw(page).game()).plays).toBe(0); expect(await len(), 'the log keeps round 1 and adds a divider').toBe(2);
      await pick(page, 'Restart game');
      expect(await round(), 'back to round 1').toBe(1); expect(await len(), 'only the round-1 divider').toBe(1);
      expect((await tw(page).game()).plays).toBe(0);
    });

    test('Enter on a menu item runs the item and does NOT also play the word being built', async ({ page }) => {
      await open(page, '&seed=spike&curv=-18&skip=1&decoys=10');
      const w = await page.evaluate(() => { const t = (window as any).__tilewise, g = t.game; for (const x of t.rules.VALID) { if (x === g.secret) continue; const pool = g.rack.map((y: any) => y.ch); let ok = true; for (const c of x) { const i = pool.indexOf(c); if (i < 0) { ok = false; break } pool.splice(i, 1) } if (ok) return x } return '' });
      await page.keyboard.type(w); expect((await tw(page).game()).cur.length).toBe(5);
      await page.click('#menu-btn'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');   // "Whole wall"
      await page.waitForTimeout(300);
      const g = await tw(page).game();
      expect(g.plays, 'the word was not played').toBe(0); expect(g.cur.length, 'the tiles are still placed').toBe(5);
      await expect(page.locator('#menu-list')).toBeHidden();
    });
  });

  test.describe('Tilewise: end of a round on a phone', () => {
    test('a win warps, then shows Plays + In the news with a Play again button (no automatic new puzzle)', async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage(); await open(page, '&seed=spike&curv=-18&skip=1&winms=1500');
      const inView = (id: string) => page.evaluate((i) => { const p = (window as any).__tilewise.stage.clientPointForContent(i, 170, 120); return !!p && p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight; }, id);
      expect(await page.locator('#play-again').isHidden(), 'no button while playing').toBe(true);
      expect(await inView('log')).toBe(false);
      const g = await tw(page).game(); const used = new Set<number>();
      for (const ch of g.secret) { const i = g.rack.findIndex((t, k) => t.ch === ch && !used.has(k)); used.add(i); const pt = await client(page, 'rack', 16 + (i % 5) * 64 + 28, 16 + Math.floor(i / 5) * 64 + 28); await page.touchscreen.tap(pt.x, pt.y); await page.waitForTimeout(80); }
      const pb = await client(page, 'rack', 16 + 0 * 63.6 + 28.8, 150 + 18); await page.touchscreen.tap(pb.x, pb.y);
      await page.waitForTimeout(500);
      expect((await tw(page).game()).won).toBe(true);
      expect(await page.evaluate(() => (window as any).__tilewise.warping), 'stars warp while the result shows').toBe(true);
      await page.waitForTimeout(3000);
      expect(await page.evaluate(() => (window as any).__tilewise.round), 'no automatic new puzzle on a phone').toBe(1);
      await expect(page.locator('#play-again')).toBeVisible();
      expect(await inView('log'), 'the Plays panel is in view').toBe(true); expect(await inView('news'), 'the In the news panel is in view').toBe(true);
      const bb = (await page.locator('#play-again').boundingBox())!;
      expect(bb.y + bb.height).toBeLessThanOrEqual(844); expect(bb.x).toBeGreaterThanOrEqual(0); expect(bb.x + bb.width).toBeLessThanOrEqual(390);
      await page.screenshot({ path: 'test-results/tilewise-phone-win.png' });
      await page.locator('#play-again').tap(); await page.waitForTimeout(1200);
      expect(await page.evaluate(() => (window as any).__tilewise.round), 'Play again starts round 2').toBe(2);
      await expect(page.locator('#play-again')).toBeHidden();
      expect((await tw(page).game()).plays).toBe(0);
      expect(await inView('board'), 'back at Play View').toBe(true);
      await ctx.close();
    });
  });

  test.describe('Tilewise: the word list', () => {
    test('real words are accepted, invented ones are not, and every answer is valid', async ({ page }) => {
      await open(page, 'seed=spike&skip=1&go=0&news=0'.replace('&go=0', ''));
      const r = await page.evaluate(() => {
        const V = (window as any).__tilewise.rules.VALID as Set<string>;
        const real = ['plant', 'world', 'chess', 'grand', 'theft', 'prime', 'beach', 'aegis', 'agree', 'pizza', 'crane', 'books'];
        const fake = ['agees', 'agres', 'apiis', 'apism', 'amper', 'cahiz', 'bache', 'hache', 'xxxxx', 'qwert'];
        const answers = ((window as any).__tilewise.rules.answers as string[]);
        return { real: real.filter((w) => !V.has(w)), fake: fake.filter((w) => V.has(w)), size: V.size, missingAnswers: answers.filter((w) => !V.has(w)).length, answers: answers.length };
      });
      expect(r.real, 'real words rejected').toEqual([]);
      expect(r.fake, 'invented words accepted').toEqual([]);
      expect(r.size).toBeGreaterThan(8000); expect(r.size).toBeLessThan(10000);
      expect(r.answers).toBeGreaterThan(700); expect(r.missingAnswers).toBe(0);
    });
  });

  test.describe('Tilewise: score in the menu', () => {
    test('the Menu button is an ellipsis icon, and the menu shows the score', async ({ page }) => {
      await open(page, 'seed=spike&skip=1&decoys=10');
      const btn = page.locator('#menu-btn');
      expect((await btn.innerText()).trim(), 'an icon, no text').toBe('');
      expect(await btn.getAttribute('aria-label')).toBe('Menu');
      expect(await btn.locator('svg circle').count(), 'three dots').toBe(3);
      await btn.click();
      await expect(page.locator('#score-now')).toHaveText('0');
      await expect(page.locator('#score-meta')).toHaveText('Total 0 · Round 1 · Play 1 of 6');
      await expect(page.getByRole('menuitem')).toHaveCount(5);
      await page.keyboard.press('Escape');                                    // focus is still on the menu button...
      const w = await page.evaluate(() => { const t = (window as any).__tilewise, g = t.game; for (const x of t.rules.VALID) { if (x === g.secret) continue; const pool = g.rack.map((y: any) => y.ch); let ok = true; for (const c of x) { const i = pool.indexOf(c); if (i < 0) { ok = false; break } pool.splice(i, 1) } if (ok) return x } return '' });
      await page.keyboard.type(w);                                            // ...and typing must still reach the game
      expect((await tw(page).game()).cur.length, 'typing works right after closing the menu').toBe(5);
      await page.keyboard.press('Backspace'); expect((await tw(page).game()).cur.length, 'Backspace too').toBe(4);
      await page.keyboard.type(w.slice(-1)); await page.locator('body').click({ position: { x: 5, y: 400 } }); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      const pts = (await tw(page).game()).score; expect(pts).toBeGreaterThan(0);
      await page.click('#menu-btn');
      await expect(page.locator('#score-now')).toHaveText(String(pts));
      await expect(page.locator('#score-meta')).toHaveText(`Total ${pts} · Round 1 · Play 2 of 6`);
      await page.getByRole('menuitem', { name: /^New puzzle/ }).click();      // the round's points go into the total
      await page.click('#menu-btn');
      await expect(page.locator('#score-now')).toHaveText('0');
      await expect(page.locator('#score-meta')).toHaveText(`Total ${pts} · Round 2 · Play 1 of 6`);
      await page.getByRole('menuitem', { name: /^Restart game/ }).click();     // restart wipes it
      await page.click('#menu-btn');
      await expect(page.locator('#score-meta')).toHaveText('Total 0 · Round 1 · Play 1 of 6');
      await page.screenshot({ path: 'test-results/tilewise-menu-score.png' });
    });
  });
});
