import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The demo's front door: the 3D WORKSPACE tab — five live panels hung in one three.js scene above a floor grid, opening in the DAY (paper) theme and following the page's THEME drop-down, with the
 * camera as the interface: scroll to zoom, Overview to zoom the whole workspace out until everything is in frame, □ to expand a panel (and back), ▶ Tour to play it. (page.evaluate callbacks run in the page.)
 */
async function open(page: Page, q = '') {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/' + q);
  await page.waitForFunction(() => !!(window as any).__ws3d);
  await page.waitForTimeout(1200);
}
/** the panels' on-screen extents as fractions of the stage canvas (body + bar corners): within [0, 1] = in frame */
const extents = (page: Page) => page.evaluate(() => { const st = (window as any).__ws3d.stage; st.camera.updateMatrixWorld(true); st.camera.updateProjectionMatrix();
  const out: Record<string, { minX: number; maxX: number; minY: number; maxY: number }> = {};
  for (const [id, p] of st.panels) { p.group.updateWorldMatrix(true, true); const ppu = st.pxPerUnit, w = p.content.width / ppu, bh = p.content.height / ppu, bar = 26 / ppu;
    let a = { minX: 9, maxX: -9, minY: 9, maxY: -9 };
    for (const [cx, cy] of [[-w / 2, -bh / 2], [w / 2, -bh / 2], [-w / 2, bh / 2 + bar], [w / 2, bh / 2 + bar]]) { const v = p.body.localToWorld(new p.group.position.constructor(cx, cy, 0)); v.project(st.camera);
      a = { minX: Math.min(a.minX, (v.x + 1) / 2), maxX: Math.max(a.maxX, (v.x + 1) / 2), minY: Math.min(a.minY, (1 - v.y) / 2), maxY: Math.max(a.maxY, (1 - v.y) / 2) }; }
    out[id] = a; } return out; });
/** how far the camera is from the (z = 0) layout plane — the zoom level (getCameraPose's target is only a look-at point one unit ahead) */
const dist = (page: Page) => page.evaluate(() => Math.abs((window as any).__ws3d.stage.camera.position.z));
const settle = async (page: Page) => { let prev = await dist(page); for (let i = 0; i < 30; i++) { await page.waitForTimeout(150); const d = await dist(page); if (Math.abs(d - prev) < 1e-4) break; prev = d; } };
const allIn = (e: Awaited<ReturnType<typeof extents>>) => Object.values(e).every((c) => c.minX >= -0.01 && c.maxX <= 1.01 && c.minY >= -0.01 && c.maxY <= 1.01);

test.describe('demo: the 3D Workspace tab', () => {
  test('it is the front door, in the Default (dark) theme (set on load): five panels in one scene, the whole workspace in frame', async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
    await open(page);
    await expect(page.locator('.tab-btn.active')).toHaveText(/3D Workspace/);
    await expect(page.locator('.demo-shell')).not.toHaveClass(/cathode-light/);                  // the default is a dark theme
    await expect(page.locator('[data-testid="ws3d"]')).toHaveClass(/t-none/);
    expect(await page.evaluate(() => [...(window as any).__ws3d.stage.panels.keys()].sort())).toEqual(['candle', 'log', 'tilt', 'trades', 'wall']);
    expect(allIn(await extents(page)), 'the start view frames every panel').toBe(true);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.barStyle)).toBe('cockpit');
    // the look is the Theme drop-down's — there are no separate Day / Night buttons
    await expect(page.locator('.demo-bar select').first()).toHaveValue('none');
    await expect(page.getByRole('button', { name: /Night|Day/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('zoom in and out: the wheel zooms the camera; Overview zooms back out until EVERY panel is in frame; Recenter goes home', async ({ page }) => {
    await open(page);
    await settle(page);
    const home = await dist(page);
    // scroll over empty scene → the camera dollies in
    await page.mouse.move(750, 800);                                                              // (open floor, under the workspace: a wheel over a panel scrolls ITS content instead)
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(60); }
    await settle(page);
    const zoomed = await dist(page);
    expect(zoomed, 'the wheel zoomed IN').toBeLessThan(home * 0.8);
    expect(allIn(await extents(page)), 'zoomed in, not everything is in frame').toBe(false);
    await page.getByRole('button', { name: 'Overview' }).click();
    await page.waitForTimeout(1100); await settle(page);
    expect(allIn(await extents(page)), 'Overview: every panel is in frame again').toBe(true);
    expect(await dist(page)).toBeGreaterThan(zoomed);
    // zoom in again, then Recenter
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(60); }
    await settle(page);
    await page.getByRole('button', { name: 'Recenter' }).click();
    await page.waitForTimeout(1100); await settle(page);
    expect(Math.abs((await dist(page)) - home) / home, 'back at the start distance').toBeLessThan(0.02);
  });

  test('□ expands a panel (the camera flies in until it fills the view) and restores (flies back out); a double-click on a title bar does the same', async ({ page }) => {
    await open(page);
    await settle(page);
    const home = await dist(page);
    const c = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForControl('candle', 'maximize'));
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(1000); await settle(page);
    const e = (await extents(page)).candle;
    expect(e.maxX - e.minX, 'the expanded panel fills the width').toBeGreaterThan(0.9);
    expect(await dist(page)).toBeLessThan(home * 0.6);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.panels.get('candle').maximized)).toBe(true);
    const c2 = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForControl('candle', 'maximize'));
    await page.mouse.click(c2.x, c2.y);
    await page.waitForTimeout(1000); await settle(page);
    expect(Math.abs((await dist(page)) - home) / home, 'restored: back where the camera was').toBeLessThan(0.03);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.panels.get('candle').maximized)).toBe(false);
    // a double-click on the title bar expands (and a second one restores)
    const bar = await page.evaluate(() => { const b = (window as any).__ws3d.stage.clientPointForBar('candle'); return { x: b.x - 120, y: b.y }; });
    await page.mouse.dblclick(bar.x, bar.y);
    await page.waitForTimeout(1000); await settle(page);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.expandedId), 'double-click expanded it').toBe('candle');
    expect(await dist(page)).toBeLessThan(home * 0.6);
    const bar2 = await page.evaluate(() => { const b = (window as any).__ws3d.stage.clientPointForBar('candle'); return { x: b.x - 120, y: b.y }; });
    await page.mouse.dblclick(bar2.x, bar2.y);
    await page.waitForTimeout(1000); await settle(page);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.expandedId), 'a second one restored it').toBeNull();
    expect(Math.abs((await dist(page)) - home) / home).toBeLessThan(0.03);
  });

  test('a THEME change keeps what you did: every panel\'s size + place, the camera, and an expanded panel with its way back — □ still restores the view you had', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await settle(page);
    const snap = () => page.evaluate(() => { const st = (window as any).__ws3d.stage; const l = st.getLayout(); const p = st.getCameraPose(); return { sizes: Object.fromEntries(Object.entries(l).map(([k, v]: [string, any]) => [k, v.size ? [v.size.w, v.size.h] : null])), pos: Object.fromEntries(Object.entries(l).map(([k, v]: [string, any]) => [k, [v.x, v.y]])), cam: [...p.position] as number[], expanded: st.expandedId as string | null, back: st.expansion ? [...st.expansion.pose.position] as number[] : null }; });
    // resize a panel (its bottom-right grip), expand ANOTHER one
    const w0 = (await snap()).sizes.trades![0];
    const g = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForHandle('trades'));
    await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.x + 60, g.y + 40, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(300);
    const home = await page.evaluate(() => [...(window as any).__ws3d.stage.getCameraPose().position] as number[]);
    const c = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForControl('candle', 'maximize'));
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(1000); await settle(page);
    const a = await snap();
    expect(a.sizes.trades![0], 'the resize took').not.toBe(w0); expect(a.expanded).toBe('candle');
    // change the theme
    await page.locator('.demo-bar select').first().selectOption('paper');
    await page.waitForTimeout(1500); await settle(page);
    const b = await snap();
    expect(b.sizes, 'every size kept').toEqual(a.sizes);
    for (const k of Object.keys(a.pos)) { expect(Math.abs(b.pos[k][0] - a.pos[k][0]), k + ' x').toBeLessThan(0.01); expect(Math.abs(b.pos[k][1] - a.pos[k][1]), k + ' y').toBeLessThan(0.01); }
    expect(b.expanded, 'still expanded').toBe('candle');
    b.cam.forEach((v, i) => expect(Math.abs(v - a.cam[i]), 'the camera stayed').toBeLessThan(0.02));
    b.back!.forEach((v, i) => expect(Math.abs(v - a.back![i]), 'and so did the way back').toBeLessThan(0.02));
    expect(await page.evaluate(() => (window as any).__ws3d.stage.panels.get('candle').maximized), 'the control says restore').toBe(true);
    // □ restores the view you had before the expand
    const c2 = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForControl('candle', 'maximize'));
    await page.mouse.click(c2.x, c2.y);
    await page.waitForTimeout(1000); await settle(page);
    const d = await snap();
    expect(d.expanded).toBeNull();
    d.cam.forEach((v, i) => expect(Math.abs(v - home[i]), '□ flew back to the view from before the expand').toBeLessThan(0.03));
  });

  test('▶ Tour demonstrates the whole vocabulary by itself — zoom out, FLY IN on a panel and FLY OUT again, a pop-up joining the wall (and the camera flying back), a full 360° spin round the wall — and ends where it began', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await settle(page);
    const home = await dist(page);
    const caption = page.locator('.ws3d-caption');
    const st = (f: string) => page.evaluate((x) => { const w = (window as any).__ws3d; return x === 'expanded' ? w.stage.expandedId : x === 'popup' ? w.stage.panels.has('about-wall') : x === 'rotating' ? w.rotating() : null; }, f);
    await page.getByRole('button', { name: '▶ Tour' }).click();
    await expect(caption).toContainText('Zoom out', { timeout: 4000 });
    await expect(caption).toContainText('Fly in', { timeout: 6000 });
    await expect.poll(() => st('expanded'), { timeout: 4000 }).toBe('trades');                         // flew in on a panel: expanded
    await page.waitForTimeout(600); await settle(page);                                                 // (the flight takes a moment, longer under load)
    expect(await dist(page), 'the camera flew in').toBeLessThan(home * 0.7);
    await expect(caption).toContainText('Fly out', { timeout: 8000 });
    await expect.poll(() => st('expanded'), { timeout: 4000 }).toBeNull();                              // …and out: the view from before
    await expect(caption).toContainText('pop-up', { timeout: 12_000 });
    await expect.poll(() => st('popup'), { timeout: 4000 }).toBe(true);                                 // a pop-up joined the wall
    await expect(caption).toContainText('Close it', { timeout: 6000 });
    await expect.poll(() => st('popup'), { timeout: 4000 }).toBe(false);                                // closed; the camera flies back
    await expect(caption).toContainText('Rotate', { timeout: 8000 });
    await expect.poll(() => st('rotating'), { timeout: 3000 }).toBe(true);                              // the 360° spin
    await expect(caption).toContainText('Back out', { timeout: 20_000 });
    expect(await st('rotating'), 'the spin finished').toBe(false);
    await expect(caption).toHaveCount(0, { timeout: 8000 });                                            // the tour ended …
    await expect(page.getByRole('button', { name: '▶ Tour' })).toBeVisible();
    await settle(page);
    expect(Math.abs((await dist(page)) - home) / home, '… back at the overview').toBeLessThan(0.05);
    expect(await st('popup')).toBe(false);
  });

  test('■ Stop ends the tour anywhere: stopped mid fly-in, the camera flies back out and nothing is left open', async ({ page }) => {
    await open(page);
    await settle(page);
    const home = await dist(page);
    await page.getByRole('button', { name: '▶ Tour' }).click();
    await expect(page.locator('.ws3d-caption')).toContainText('Fly in', { timeout: 8000 });
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: '■ Stop' }).click();
    await expect(page.locator('.ws3d-caption')).toHaveCount(0);
    await page.waitForTimeout(1200); await settle(page);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.expandedId), 'no longer expanded').toBeNull();
    expect(Math.abs((await dist(page)) - home) / home, 'flew back to where it started').toBeLessThan(0.05);
  });

  test('the Theme drop-down re-dresses the scene live — panels, title bars, Display menu, backdrop, floor — keeping the camera; leaving the tab keeps the theme; ⓘ opens a pop-up', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { const w = (window as any).__ws3d; return w.stage.flyTo(w.stage.facingPose('trades', { margin: 0.2 }), 0); });   // zoom in a little so there is a camera pose to keep
    await page.waitForTimeout(300);
    const pose = await page.evaluate(() => (window as any).__ws3d.stage.getCameraPose());
    const sel = page.locator('.demo-bar select').first();
    const bar = () => page.evaluate(() => (window as any).__ws3d.stage.barColors.bg as string);
    const floorColor = () => page.evaluate(() => '#' + (window as any).__ws3d.floor.material.uniforms.uColor.value.getHexString());
    expect(await bar(), 'the default is the dark theme').toBe('#12122a');
    const paperFloor = await floorColor();   // (the start theme's floor)
    await sel.selectOption('phosphor');
    await page.waitForTimeout(900);
    await expect(page.locator('.demo-shell')).not.toHaveClass(/cathode-light/);
    await expect(page.locator('[data-testid="ws3d"]')).toHaveClass(/t-phosphor/);
    expect(await bar(), 'the stage default bar').toBe('#08130e');
    expect(await floorColor(), 'the floor wears the theme').not.toBe(paperFloor);
    const pose2 = await page.evaluate(() => (window as any).__ws3d.stage.getCameraPose());
    pose.position.forEach((v: number, i: number) => expect(pose2.position[i]).toBeCloseTo(v, 1));   // the camera did not move
    await sel.selectOption('amber');
    await page.waitForTimeout(900);
    expect(await bar()).toBe('#1a1205');
    await sel.selectOption('none');
    await page.waitForTimeout(900);
    expect(await bar()).toBe('#12122a');
    await sel.selectOption('paper');
    await page.waitForTimeout(900);
    await expect(page.locator('.demo-shell')).toHaveClass(/cathode-light/);
    expect(await bar()).toBe('#e6edf6');
    // ⓘ on a panel explains it
    await page.evaluate(() => { const w = (window as any).__ws3d; return w.stage.flyTo(w.stage.framePose(), 0); });
    await page.waitForTimeout(300);
    const i = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForControl('wall', 'info'));
    await page.mouse.click(i.x, i.y);
    await expect.poll(() => page.evaluate(() => (window as any).__ws3d.stage.panels.has('about-wall'))).toBe(true);   // ⓘ opens a POP-UP in the wall (see stage-popup.spec.ts for where it lands and how the view comes back)
    // another tab and back: the theme is whatever the drop-down says (the tab does not fight it)
    await sel.selectOption('amber');
    await page.getByRole('button', { name: 'GRID' }).click();
    await expect(sel).toHaveValue('amber');
    await page.getByRole('button', { name: '3D Workspace' }).click();
    await page.waitForFunction(() => !!(window as any).__ws3d);
    await expect(page.locator('[data-testid="ws3d"]')).toHaveClass(/t-amber/);
  });

  test('a FLOOR GRID lies under the workspace: in the scene, below every panel, in the theme\'s colour — one plane, always visible', async ({ page }) => {
    await open(page);
    await settle(page);
    const f = await page.evaluate(() => { const w = (window as any).__ws3d, st = w.stage; const fl = w.floor;
      let lowest = 9; for (const p of st.panels.values()) lowest = Math.min(lowest, p.group.position.y - p.content.height / st.pxPerUnit / 2);
      return { inScene: st.scene.children.includes(fl), y: fl.position.y as number, lowest, order: fl.renderOrder as number }; });
    expect(f.inScene).toBe(true);
    expect(f.y, 'below the lowest panel').toBeLessThan(f.lowest);
    expect(f.order, 'drawn under the panels').toBeLessThan(0);
    // pixels: the strip under the workspace changes when the floor is hidden (it is drawn) …
    const strip = { x: 200, y: 800, width: 1100, height: 80 };
    const shot = async (floorVisible: boolean, clip: { x: number; y: number; width: number; height: number }) => { await page.evaluate((v) => { const w = (window as any).__ws3d; w.floor.visible = v; w.stage.invalidate(); }, floorVisible); await page.waitForTimeout(200); return (await page.screenshot({ clip })).toString('base64'); };
    expect(await shot(true, strip), 'the floor is drawn under the workspace').not.toBe(await shot(false, strip));
    // … and the floor is faint behind the wall (min strength .5), full in front — so it reads as ONE plane under the workspace
  });

  test('⟳ Rotate spins the camera a FULL 360° around the wall — the floor coming up to full strength behind it — and lands exactly where it began; the button stops it (flying home), a drag takes the camera where it is', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await settle(page);
    const home = await page.evaluate(() => { const p = (window as any).__ws3d.stage.getCameraPose(); return [...p.position]; });
    const state = () => page.evaluate(() => { const w = (window as any).__ws3d, p = w.stage.camera.position, u = w.floor.material.uniforms.uBack.value as number;
      return { rot: w.rotating() as boolean, az: Math.atan2(p.x, p.z) as number, mix: u, pos: [p.x, p.y, p.z] }; });
    const btn = page.getByRole('button', { name: /Rotate|■ Spin/ });
    const s0 = await state();
    expect(s0.mix, 'from the front the floor behind the wall is at its faint minimum (uBack 0)').toBe(0);
    await btn.click();
    await expect(btn).toHaveText('■ Spin'); await expect(btn).toHaveAttribute('aria-pressed', 'true');
    // follow the camera round: its angle about the wall, unwrapped, must cover a FULL turn; behind the wall the floor is at full strength
    let prev = s0.az, total = 0, maxMix = 0;
    for (let i = 0; i < 300; i++) {
      await page.waitForTimeout(150);
      const s1 = await state();
      let d = s1.az - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      total += d; prev = s1.az; maxMix = Math.max(maxMix, s1.mix);
      if (!s1.rot) break;
    }
    expect(Math.abs(total), 'a FULL 360° turn (2π)').toBeGreaterThan(2 * Math.PI * 0.93);
    expect(maxMix, 'the whole floor appeared behind the wall').toBeGreaterThan(0.95);
    // it ends exactly where it began, with the back hidden again
    await expect(btn).toHaveText('⟳ Rotate', { timeout: 5000 });
    await page.waitForTimeout(400);
    const s2 = await state();
    expect(s2.rot).toBe(false);
    s2.pos.forEach((v: number, k: number) => expect(Math.abs(v - home[k]), 'landed where it began').toBeLessThan(0.02));
    expect(s2.mix).toBe(0);
    // the button again, mid-spin: it STOPS and flies back to where the spin began
    await btn.click(); await page.waitForTimeout(2500);
    expect((await state()).rot).toBe(true);
    await btn.click();
    await page.waitForTimeout(1500); await settle(page);
    const s3 = await state();
    expect(s3.rot).toBe(false); s3.pos.forEach((v: number, k: number) => expect(Math.abs(v - home[k])).toBeLessThan(0.05));
    // a drag mid-spin takes the camera: the spin stops WHERE IT IS (it does not fly home)
    await btn.click(); await page.waitForTimeout(2500);
    await page.mouse.move(700, 500); await page.mouse.down(); await page.mouse.move(720, 503, { steps: 3 }); await page.mouse.up();
    await page.waitForTimeout(400);
    const s4 = await state();
    expect(s4.rot, 'a drag stopped the spin').toBe(false);
    expect(Math.hypot(s4.pos[0] - home[0], s4.pos[2] - home[2]), 'and left the camera where it was taken (not home)').toBeGreaterThan(0.3);
    await expect(btn).toHaveText('⟳ Rotate');
    // Recenter flies home from wherever
    await page.getByRole('button', { name: 'Recenter' }).click();
    await page.waitForTimeout(1500); await settle(page);
    (await state()).pos.forEach((v: number, k: number) => expect(Math.abs(v - home[k])).toBeLessThan(0.05));
  });

  const overlaps = (page: Page, id: string) => page.evaluate(([pid]) => { const st = (window as any).__ws3d.stage, ppu = st.pxPerUnit; const fp = (p: any) => { const w = p.content.width / ppu, h = p.content.height / ppu, b = 26 / ppu; return { x0: p.group.position.x - w / 2, x1: p.group.position.x + w / 2, y0: p.group.position.y - h / 2, y1: p.group.position.y + h / 2 + b }; };
    const a = fp(st.panels.get(pid)); return [...st.panels.entries()].filter(([k, p]: [string, any]) => { if (k === pid) return false; const b = fp(p); return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0; }).map(([k]: [string, any]) => k) as string[]; }, [id]);


  test('a click on a card of the CHARTS WALL opens that card\'s chart as a pop-up in the wall (a free spot, the camera flying to it, □ flies back); the theme drop-down says what the scene is; the floor behind the wall is always visible', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await settle(page);
    // the drop-down names the theme in force
    expect(await page.evaluate(() => { const s = document.querySelector('.demo-bar select') as HTMLSelectElement; return s.selectedOptions[0].textContent!.trim(); })).toBe('Default (dark)');
    // the floor behind the wall is there from the front (fainter), not only after a rotation
    const behind = await page.evaluate(() => { const f = (window as any).__ws3d.floor.material; return f.fragmentShader.includes('max(uBack, 0.5)') && f.uniforms.uBack.value === 0; });
    expect(behind, 'at the front the behind-the-wall floor is drawn (min strength .5), not discarded').toBe(true);
    // click a card in the wall
    const before = await page.evaluate(() => [...(window as any).__ws3d.stage.getCameraPose().position] as number[]);
    const pt = await page.evaluate(() => { const st = (window as any).__ws3d.stage, p = st.panels.get('wall'), r = st.canvas.getBoundingClientRect(); const v = p.group.position.clone(); v.x -= p.content.width / st.pxPerUnit / 4; v.y += p.content.height / st.pxPerUnit / 6; v.project(st.camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; });
    await page.mouse.click(pt.x, pt.y);
    await expect.poll(() => page.evaluate(() => [...(window as any).__ws3d.stage.panels.keys()].filter((k: string) => k.startsWith('wallchart-')).length), { timeout: 6000 }).toBe(1);
    await page.waitForTimeout(1200); await settle(page);
    const id = await page.evaluate(() => [...(window as any).__ws3d.stage.panels.keys()].find((k: string) => k.startsWith('wallchart-')) as string);
    expect(await page.evaluate(() => (window as any).__ws3d.stage.expandedId)).toBe(id);
    expect(await overlaps(page, id), 'it joined the wall in a free spot').toEqual([]);
    const m = await page.evaluate((x) => (window as any).__ws3d.stage.clientPointForControl(x, 'maximize'), id);
    await page.mouse.click(m.x, m.y);
    await page.waitForTimeout(1000); await settle(page);
    const after = await page.evaluate(() => [...(window as any).__ws3d.stage.getCameraPose().position] as number[]);
    after.forEach((v, k) => expect(Math.abs(v - before[k]), 'flew back').toBeLessThan(0.03));
  });

  test('every panel has a thin FRAME round its body and title bar — in the theme\'s rule colour, its accent when focused, also on a pop-up', async ({ page }) => {
    await open(page);
    await settle(page);
    const frames = () => page.evaluate(() => { const st = (window as any).__ws3d.stage; return [...st.panels.entries()].map(([id, p]: [string, any]) => { const l = p.group.children.find((c: any) => c.isLineLoop); return { id, has: !!l, hex: l ? '#' + l.material.color.getHexString() : '', w: l ? l.scale.x : 0, h: l ? l.scale.y : 0, pw: p.content.width / st.pxPerUnit }; }); });
    const a = await frames();
    expect(a.length).toBe(5);
    for (const f of a) { expect(f.has, f.id + ' has a frame').toBe(true); expect(f.w, 'as wide as the panel').toBeCloseTo(f.pw, 3); expect(f.h, 'body + bar').toBeGreaterThan(0); }
    expect(new Set(a.map((f) => f.hex)).size, 'one rule colour at rest').toBe(1);
    expect(a[0].hex, 'the dark theme rule colour').toBe('#26324a');
    await page.evaluate(() => (window as any).__ws3d.stage.setFocus('candle')); await page.waitForTimeout(250);
    const b = await frames();
    expect(b.find((f) => f.id === 'candle')!.hex, 'the focused panel\'s frame takes the accent').toBe('#40a0f0');
    expect(b.filter((f) => f.id !== 'candle').every((f) => f.hex === '#26324a')).toBe(true);
    await page.getByRole('button', { name: 'Tour' }).count();                              // (a pop-up joins through the same path)
    await page.evaluate(() => (window as any).__ws3d.openAbout('wall')); await page.waitForTimeout(1200);
    expect((await frames()).find((f) => f.id === 'about-wall')?.has, 'a pop-up is framed too').toBe(true);
  });

  test.describe('on a phone (390px, touch)', () => {
    test.use({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    test('a compact layout: four full-size touch buttons in one row (nothing squeezed, nothing off-screen), no sideways scroll, the start view is the readable chart panel, the touch hint — and the buttons work by tap', async ({ page }) => {
      await page.goto('/');
      await page.waitForFunction(() => !!(window as any).__ws3d, null, { timeout: 15_000 });
      await page.waitForTimeout(2200);
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth,
        btns: [...document.querySelectorAll('.ws3d-btn')].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, w: r.width, h: r.height, label: b.textContent!.trim() }; }),
        title: getComputedStyle(document.querySelector('.ws3d-title')!).display, desk: getComputedStyle(document.querySelector('.ws3d-hint-desk')!).display, touch: document.querySelector('.ws3d-hint-touch') ? getComputedStyle(document.querySelector('.ws3d-hint-touch')!).display : 'none' }));
      expect(m.sw, 'no sideways page scroll').toBeLessThanOrEqual(m.iw);
      expect(m.btns.length).toBe(4);
      for (const b of m.btns) { expect(b.h, b.label + ' is a real touch target').toBeGreaterThanOrEqual(40); expect(b.w, b.label).toBeGreaterThanOrEqual(70); expect(b.l).toBeGreaterThanOrEqual(0); expect(b.r, b.label + ' on screen').toBeLessThanOrEqual(m.iw); }
      for (let i = 1; i < m.btns.length; i++) { expect(m.btns[i].t, 'one row').toBeCloseTo(m.btns[0].t, 0); expect(m.btns[i].l, 'no overlap').toBeGreaterThanOrEqual(m.btns[i - 1].r); }
      expect(m.title, 'the title gives way to the buttons').toBe('none'); expect(m.desk, 'no mouse/keyboard hint').toBe('none'); expect(m.touch, 'the touch hint').toBe('block');
      // the start view is the chart panel filling the width (not the whole wall as a strip)
      const fill = await page.evaluate(() => { const st = (window as any).__ws3d.stage, p = st.panels.get('candle'); const c = p.group.position.clone(), e = c.clone(); e.x += p.content.width / st.pxPerUnit / 2; c.project(st.camera); e.project(st.camera); return e.x - c.x; });   // (half the panel's width, as a fraction of half the canvas: 1 = fills the width)
      expect(fill, 'the chart spans most of the screen width').toBeGreaterThan(0.8);
      // by tap: Overview frames every panel (the chart gets smaller), Recenter comes back
      const half = () => page.evaluate(() => { const st = (window as any).__ws3d.stage, p = st.panels.get('candle'); const c = p.group.position.clone(), e = c.clone(); e.x += p.content.width / st.pxPerUnit / 2; c.project(st.camera); e.project(st.camera); return e.x - c.x; });
      const h0 = await half();
      await page.getByRole('button', { name: 'Overview' }).tap();
      await expect.poll(half, { timeout: 8000, message: 'Overview zoomed out' }).toBeLessThan(h0 * 0.6);
      await page.getByRole('button', { name: 'Recenter' }).tap();
      await expect.poll(async () => Math.abs((await half()) - h0), { timeout: 8000, message: 'Recenter came back' }).toBeLessThan(0.05);
    });
  });

  test('a right-click on EMPTY scene opens the Display menu for ALL visible panels — a switch and the bend apply to every one; a right-click on a panel still opens that panel\'s own', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await settle(page);
    const state = () => page.evaluate(() => { const st = (window as any).__ws3d.stage; const ps = [...st.panels.values()] as any[]; return { glow: ps.map((p) => p.display.glow as boolean), mag: ps.map((p) => p.display.magnify as boolean), curve: ps.map((p) => p.display.curvature as number), all: !!st.menu?.all, open: !!st.menu?.isOpen }; });
    // an empty spot of the scene (below the wall)
    const empty = { x: 700, y: 760 };
    expect(await page.evaluate(([x, y]) => (window as any).__ws3d.stage.pick(x, y), [empty.x, empty.y])).toBeNull();
    const s0 = await state();
    await page.mouse.click(empty.x, empty.y, { button: 'right' }); await page.waitForTimeout(500);
    const open1 = await state();
    expect(open1.open && open1.all, 'the scene menu is open, for all panels').toBe(true);
    // the Glow switch → every panel glows
    const glow = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForMenuRow('glow'));
    await page.mouse.click(glow.x, glow.y); await page.waitForTimeout(300);
    const s1 = await state();
    const wasOn = s0.glow.every(Boolean);                                  // (amber's panels glow by default: the switch is on when EVERY panel has it, so the click turns it OFF for all)
    expect(s1.glow.every((g) => g === !wasOn), 'the click reached every panel').toBe(true);
    // Magnify too; and the bend + steps every panel
    const mag = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForMenuRow('magnify'));
    await page.mouse.click(mag.x, mag.y); await page.waitForTimeout(250);
    expect((await state()).mag.every(Boolean), 'every panel magnifies').toBe(true);
    const plus = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForMenuRow('curve+'));
    await page.mouse.click(plus.x, plus.y); await page.waitForTimeout(250);
    const s2 = await state();
    s2.curve.forEach((c, i) => expect(c, 'each panel bent by one step').toBe(s0.curve[i] + 2));
    // the menu stays open and shows the combined state; a press elsewhere (Escape) closes it
    expect((await state()).open).toBe(true);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    expect((await state()).open).toBe(false);
    // a right-click on a PANEL opens that panel's own menu (not the scene one)
    const pt = await page.evaluate(() => (window as any).__ws3d.stage.clientPointForContent('candle', 300, 120));
    await page.mouse.click(pt.x, pt.y, { button: 'right' }); await page.waitForTimeout(400);
    const own = await state();
    expect(own.open && !own.all, 'a panel opens its own menu').toBe(true);
  });

  test('panels have a SOLID background — an opaque plane in the theme\'s surface colour under each one (nothing of the scene shows through), recoloured with the theme, hidden when collapsed', async ({ page }) => {
    await open(page);
    await settle(page);
    const backs = () => page.evaluate(() => [...(window as any).__ws3d.stage.panels.values()].map((p: any) => { const m = p.group.children.find((c: any) => c.isMesh && c.material?.isMeshBasicMaterial && !c.material.transparent && c !== p.body && c !== p.bar); return m ? { hex: '#' + m.material.color.getHexString(), visible: m.visible as boolean, opaque: !m.material.transparent, w: m.scale.x as number, pw: p.content.width / (window as any).__ws3d.stage.pxPerUnit } : null; }));
    const a = await backs();
    expect(a.length).toBe(5);
    for (const b of a) { expect(b, 'every panel has a backing').not.toBeNull(); expect(b!.opaque).toBe(true); expect(b!.visible).toBe(true); expect(b!.w, 'as wide as the panel').toBeCloseTo(b!.pw, 3); }
    expect(a[0]!.hex, 'dark surface').toBe('#0b1322');
    await page.locator('.demo-bar select').first().selectOption('amber'); await page.waitForTimeout(1500);
    expect((await backs())[0]!.hex, 'follows the theme').toBe('#130d04');
    // a collapsed panel is its title bar alone: no backing
    await page.evaluate(() => (window as any).__ws3d.stage.setPanelMinimized('log', true)); await page.waitForTimeout(400);
    const log = await page.evaluate(() => { const p = (window as any).__ws3d.stage.panels.get('log'); const m = p.group.children.find((c: any) => c.isMesh && c.material?.isMeshBasicMaterial && !c.material.transparent && c !== p.body && c !== p.bar); return m.visible as boolean; });
    expect(log, 'collapsed: no body, no backing').toBe(false);
  });

  test('leaving the tab and coming back gives the SAME start view (the whole wall in frame), not a cropped one', async ({ page }) => {
    test.setTimeout(60_000);
    await open(page);
    await settle(page);
    const pose = () => page.evaluate(() => (window as any).__ws3d.stage.getCameraPose().position as number[]);
    const first = await pose();
    await page.getByRole('button', { name: /^workspace$/i }).click(); await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /3D workspace/i }).first().click();
    await page.waitForFunction(() => !!(window as any).__ws3d); await page.waitForTimeout(2200); await settle(page);
    (await pose()).forEach((v, i) => expect(Math.abs(v - first[i]), 'the camera is where it started').toBeLessThan(0.02));
    expect(allIn(await extents(page)), 'every panel in frame').toBe(true);
    // …and once the user has moved the camera, the settling must not fight them
    await page.mouse.move(750, 800); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(60); } await page.waitForTimeout(1800);
    expect((await pose())[2], 'a wheel zoom was kept').toBeLessThan(first[2] - 0.05);
  });

  test('leaving the 3D Workspace tab raises no page error (a disposed stage never renders again) — with or without a theme change first', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
    await open(page);
    await page.getByRole('button', { name: /^workspace$/i }).click(); await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /3D workspace/i }).first().click();
    await page.waitForFunction(() => !!(window as any).__ws3d); await page.waitForTimeout(1500);
    await page.locator('.demo-bar select').first().selectOption('amber'); await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /^workspace$/i }).click(); await page.waitForTimeout(1500);
    expect(errors, JSON.stringify(errors)).toEqual([]);
  });
});
