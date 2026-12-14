import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * Live Go on the floor behind Tilewise. These run on the offline SAMPLE games (?go=sample) so they never depend on the network;
 * set OGS_LIVE=1 to also run the one test that talks to online-go.com.
 */
async function open(page: Page, qs = 'seed=spike&skip=1&go=sample&news=0') {
  await page.goto('/tilewise.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise);
  await page.waitForTimeout(1800);
}
const floor = (page: Page) => page.evaluate(() => {
  const f = (window as any).__tilewise.goFloor;
  return f.slots.map((s: any) => ({ x: +s.mesh.position.x.toFixed(2), y: +s.mesh.position.y.toFixed(3), z: +s.mesh.position.z.toFixed(2), moves: s.view.game?.moveCount ?? -1, size: s.view.game?.w ?? 0, stones: s.view.game ? s.view.game.board.reduce((a: number, v: number) => a + (v ? 1 : 0), 0) : 0 }));
});

test.describe('Go boards on the floor', () => {
  test('nine boards lie flat on the grid floor behind the wall, GL-clean, with stones on them', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    const b = await floor(page);
    expect(b.length).toBe(9);
    expect(new Set(b.map((x: any) => x.y)).size, 'all on one horizontal plane').toBe(1);
    expect(b[0].y, 'just above the grid').toBeLessThan(-1.5);
    expect(b.every((x: any) => x.stones > 5), JSON.stringify(b.map((x: any) => x.stones))).toBe(true);
    expect(new Set(b.map((x: any) => x.size)).size, 'a mix of 19 / 13 / 9').toBe(3);
    const panels = await page.evaluate(() => [...(window as any).__tilewise.stage.panels.values()].every((p: any) => p.group.position.z === 0 && p.group.rotation.y === 0));
    expect(panels, 'the Tilewise panels stay on their one vertical plane').toBe(true);
    expect(await page.evaluate(() => (window as any).__tilewise.goFloor.status)).toBe('sample');
    await page.screenshot({ path: 'test-results/tilewise-go-floor.png' });
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('the boards drift toward you with the floor, wrap to the far end, and the games keep moving', async ({ page }) => {
    await open(page);
    const a = await floor(page); await page.waitForTimeout(3200); const b = await floor(page);
    expect(b.some((x: any, i: number) => x.z > a[i].z + 0.5 || x.z < a[i].z - 10), 'boards move toward the camera (or wrapped)').toBe(true);
    expect(b.every((x: any, i: number) => x.z !== a[i].z), 'every board is moving').toBe(true);
    expect(b.some((x: any, i: number) => x.moves > a[i].moves), 'games advance').toBe(true);
    // force a wrap: push the nearest board past the edge and let one frame run
    const wrapped = await page.evaluate(async () => {
      const f = (window as any).__tilewise.goFloor, s = f.slots[0]; s.mesh.position.z = 4.7;
      await new Promise((r) => setTimeout(r, 400)); return s.mesh.position.z;
    });
    expect(wrapped, 'went back to the far end').toBeLessThan(-10);
  });

  test('the Go rules: a corner stone is captured, a group with a liberty is not, passes count, handicap stones load', async ({ page }) => {
    await open(page, 'seed=spike&skip=1&go=0&news=0');
    const r = await page.evaluate(() => {
      const { GoGame, fromGameData } = (window as any).__tilewise.go;
      const g = new GoGame(9, 9);
      g.play({ x: 0, y: 1 }, 1); g.play({ x: 0, y: 0 }, 2); g.play({ x: 1, y: 0 }, 1);   // black surrounds the white corner stone
      const corner = g.at(0, 0), blackCaps = g.captures.black;
      const h = new GoGame(9, 9);                                                          // a two-stone white group with one liberty left is NOT captured
      h.play({ x: 1, y: 0 }, 2); h.play({ x: 2, y: 0 }, 2); h.play({ x: 0, y: 0 }, 1); h.play({ x: 1, y: 1 }, 1); h.play({ x: 2, y: 1 }, 1);
      const alive = h.at(1, 0) === 2 && h.at(2, 0) === 2;
      h.play({ x: 3, y: 0 }, 1);                                                           // ...and now it is
      const gone = h.at(1, 0) === 0 && h.at(2, 0) === 0, caps2 = h.captures.black;
      const p = new GoGame(9, 9); p.play({ x: -1, y: -1 }, 1);
      const f = fromGameData({ width: 9, height: 9, initial_player: 'white', initial_state: { black: 'cccg', white: '' }, moves: [[4, 4, 0], [5, 4, 0]] });
      return { corner, blackCaps, alive, gone, caps2, pass: p.moveCount, passStones: p.board.reduce((a: number, v: number) => a + v, 0), handi: [f.at(2, 2), f.at(2, 6), f.at(4, 4), f.at(5, 4)], toMove: f.toMove, moves: f.moveCount };
    });
    expect(r.corner).toBe(0); expect(r.blackCaps).toBe(1);
    expect(r.alive).toBe(true); expect(r.gone).toBe(true); expect(r.caps2).toBe(2);
    expect(r.pass).toBe(1); expect(r.passStones).toBe(0);
    expect(r.handi).toEqual([1, 1, 2, 1]); expect(r.moves).toBe(2); expect(r.toMove).toBe(2);
  });

  test('?go=0 turns the floor boards off; the page still plays', async ({ page }) => {
    await open(page, 'seed=spike&skip=1&go=0&news=0');
    expect(await page.evaluate(() => (window as any).__tilewise.goFloor)).toBeNull();
    expect(await page.evaluate(() => (window as any).__tilewise.stage.scene.getObjectByName('tilewise-go-floor') ?? null)).toBeNull();
  });

  test('LIVE: the floor boards fill from online-go.com', async ({ page }) => {
    test.skip(!process.env.OGS_LIVE, 'set OGS_LIVE=1 to talk to online-go.com');
    test.setTimeout(60_000);
    await page.goto('/tilewise.html?seed=spike&skip=1&news=0');
    await page.waitForFunction(() => (window as any).__tilewise?.goFloor?.status === 'live', null, { timeout: 30_000 });
    await page.waitForFunction(() => (window as any).__tilewise.goFloor.slots.filter((s: any) => s.view.game).length >= 5, null, { timeout: 30_000 });
    const info = await floor(page); console.log(JSON.stringify(info.map((x: any) => ({ moves: x.moves, size: x.size }))));
    expect(info.filter((x: any) => x.size >= 9 && x.moves > 0).length).toBeGreaterThanOrEqual(5);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/tilewise-go-floor-live.png' });
  });
});
