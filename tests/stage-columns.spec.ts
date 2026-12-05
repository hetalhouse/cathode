import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { collectConsoleErrors } from './_helpers';

/**
 * Grid columns you can arrange: drag a header left / right and where you release it is where it lands; drag it UP off the headers and it is hidden;
 * the panel's Display menu (right-click, or the ⋮ at the right of every header) then has a COLUMNS section to restore what you hid.
 * (page.evaluate callbacks are serialised into the page: each reads window.__stage3d directly.)
 */
async function open(page: Page) {
  await page.goto('/stage3d.html?static=1&curv=0');
  await page.waitForFunction(() => !!(window as any).__stage3d);
  await page.waitForTimeout(700);
}
const ids = (page: Page) => page.evaluate(() => (window as any).__stage3d.grid.model.displayCols.value.map((c: any) => c.colId as string));
const hidden = (page: Page) => page.evaluate(() => (window as any).__stage3d.grid.model.hiddenColumns.value.map((c: any) => c.colId as string));
/** a client point in column i's header, `dx` px right of its left edge (clear of the ⋮ / funnel / resize zones) */
const headerPt = (page: Page, i: number, dx = 16) => page.evaluate(([k, d]) => { const m = (window as any).__stage3d.grid.model; let x = 0; for (let j = 0; j < k; j++) x += m.displayCols.value[j].width; return (window as any).__stage3d.stage.clientPointForContent('trades', x + d, 15); }, [i, dx]);
const drag = async (page: Page, from: { x: number; y: number }, dx: number, dy: number) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 }); await page.waitForTimeout(80);
};
const menuOn = (page: Page) => page.evaluate(() => (window as any).__stage3d.stage.displayMenuPanel?.id ?? null);
const row = (page: Page, r: string) => page.evaluate(([k]) => (window as any).__stage3d.stage.clientPointForMenuRow(k), [r]);
const rightClickBody = async (page: Page) => { const c = await page.evaluate(() => (window as any).__stage3d.stage.clientPointForContent('trades', 200, 100)); await page.mouse.click(c.x, c.y, { button: 'right' }); await page.waitForTimeout(200); };

test.describe('grid columns: drag to reorder, drag up to hide, restore from the menu', () => {
  test('dragging a header RIGHT drops it where you release (and LEFT too); a click without a drag still sorts', async ({ page }) => {
    const watch = collectConsoleErrors(page);
    await open(page);
    const a = await ids(page);
    expect(a.length).toBeGreaterThanOrEqual(4);
    // column 0 → past column 2's middle: it lands between columns 2 and 3
    const from = (await headerPt(page, 0))!, to = (await headerPt(page, 3))!;      // (the left part of column 3: past column 2's middle)
    await drag(page, from, to.x - from.x, 0);
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.columnDragging), 'a drag is in progress').toBe(true);
    await page.mouse.up(); await page.waitForTimeout(150);
    const b = await ids(page);
    expect(b, 'column 0 now sits after column 2').toEqual([a[1], a[2], a[0], ...a.slice(3)]);
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.sortState.value.length), 'a drag is not a sort').toBe(0);
    // and back LEFT: the last-but-… column dragged to the very front
    const f2 = (await headerPt(page, 2))!, t0 = (await headerPt(page, 0))!;
    await drag(page, f2, t0.x - f2.x - 6, 0);
    await page.mouse.up(); await page.waitForTimeout(150);
    expect((await ids(page))[0], 'dragged to the front').toBe(b[2]);
    // a plain click on a header still sorts
    const c = (await headerPt(page, 1))!;
    await page.mouse.click(c.x, c.y); await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.sortState.value.length), 'a click sorts').toBe(1);
    expect(watch.entries, JSON.stringify(watch.entries)).toEqual([]);
  });

  test('dragging a header UP off the headers hides it; the menu\'s COLUMNS section lists it, and clicking it puts it back where it was', async ({ page }) => {
    await open(page);
    const a = await ids(page);
    const from = (await headerPt(page, 1))!;
    await drag(page, from, 0, -70);
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.columnDragging)).toBe(true);
    await page.mouse.up(); await page.waitForTimeout(150);
    expect(await ids(page), 'the column is gone from view').toEqual(a.filter((id: string) => id !== a[1]));
    expect(await hidden(page)).toEqual([a[1]]);
    // the right-click menu now has a COLUMNS section with a restore row for it
    await rightClickBody(page);
    expect(await menuOn(page)).toBe('trades');
    const r = await row(page, `col:${a[1]}`);
    expect(r, 'a restore row for the hidden column').not.toBeNull();
    await page.mouse.click(r!.x, r!.y); await page.waitForTimeout(200);
    expect(await ids(page), 'restored to its original place').toEqual(a);
    expect(await hidden(page)).toEqual([]);
    expect(await menuOn(page), 'the menu stays open (now with nothing hidden)').toBe('trades');
  });

  test('several hidden columns: a restore row each and "restore all"; the last visible column can never be hidden', async ({ page }) => {
    await open(page);
    const a = await ids(page);
    for (let k = 0; k < 2; k++) { const f = (await headerPt(page, 0))!; await drag(page, f, 0, -70); await page.mouse.up(); await page.waitForTimeout(120); }
    expect((await hidden(page)).length).toBe(2);
    await rightClickBody(page);
    expect(await row(page, 'cols-all'), 'restore all is offered').not.toBeNull();
    const all = (await row(page, 'cols-all'))!;
    await page.mouse.click(all.x, all.y); await page.waitForTimeout(200);
    expect(await hidden(page)).toEqual([]);
    expect((await ids(page)).slice().sort()).toEqual(a.slice().sort());
    await page.keyboard.press('Escape');
    // hide until one is left: the last one refuses
    for (let k = 0; k < a.length + 1; k++) { const f = (await headerPt(page, 0))!; await drag(page, f, 0, -70); await page.mouse.up(); await page.waitForTimeout(100); }
    expect((await ids(page)).length, 'one column is always left').toBe(1);
  });

  test('the ⋮ icon at the far right of a header opens the same menu, anchored under it', async ({ page }) => {
    await open(page);
    expect(await menuOn(page)).toBeNull();
    const pt = await page.evaluate(() => { const m = (window as any).__stage3d.grid.model, st = (window as any).__stage3d.stage; const w = m.displayCols.value[0].width; return st.clientPointForContent('trades', w - 12, 15); });
    await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(250);
    expect(await menuOn(page), 'the menu opened from the header icon').toBe('trades');
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.sortState.value.length), 'and the click did not sort').toBe(0);
    // it is the panel's own menu: with the COLUMNS section
    expect(await page.evaluate(() => !!(window as any).__stage3d.stage.menu?.cols), 'it has the COLUMNS section').toBe(true);
  });

  test('after a header is dragged UP (hidden), the very next click works — the drag does not swallow it', async ({ page }) => {
    await open(page);
    const f = (await headerPt(page, 0))!;
    await drag(page, f, 0, -70); await page.mouse.up(); await page.waitForTimeout(150);
    expect((await hidden(page)).length).toBe(1);
    const c = (await headerPt(page, 1))!;                                   // a plain click on a header: it must sort
    await page.mouse.click(c.x, c.y); await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).__stage3d.grid.model.sortState.value.length), 'the first click after the drag sorted').toBe(1);
  });
});
