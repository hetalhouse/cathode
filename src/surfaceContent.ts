/**
 * surfaceContent — a painter-only widget for a CathodeStage3D panel (a surface, a size, no input).
 * Lives in its own file so the Vue-free `@hetalhouse/cathode/stage` entry can export it without
 * pulling in panelContent.ts (which imports Vue for gridContent). Re-exported from panelContent.ts.
 */
import type { CathodeSurface } from './CathodeSurface'
import type { PanelContent } from './panelContent'

/** A painter-only widget (e.g. a gauge): a surface, a size, and no input. */
export function surfaceContent(
  surface: CathodeSurface,
  width: number,
  height: number,
  extra: Partial<Pick<PanelContent, 'attach' | 'pointer' | 'key' | 'resize' | 'dispose'>> = {},
): PanelContent {
  return { surface, width, height, ...extra }
}
