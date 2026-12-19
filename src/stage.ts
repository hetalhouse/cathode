/**
 * @hetalhouse/cathode/stage — the 3D stage + surface painters, with NO Vue.
 * For React / Next / Angular / vanilla hosts that only have `three`. Everything here is
 * three-only at runtime; the Vue-based contents (gridContent, …) stay in the main entry.
 */
export { CathodeStage3D, Panel3D, DEFAULT_BAR_COLORS } from './CathodeStage3D'
export type { CathodeStage3DOptions, PanelOptions, PanelLayout, StagePick, StageControls, StageCameraPose, PanelControl, ResizeEdge, PanelAction, PanelDisplay, MenuColors, MenuRow, BarColors, BarStyle } from './CathodeStage3D'
export { CathodeSurface, barrelUV, lensUV } from './CathodeSurface'
export type { CathodeSurfaceOptions, SurfaceMode, SurfacePainter, SurfaceLook } from './CathodeSurface'
export { surfaceContent } from './surfaceContent'
export type { PanelContent, PanelPointerEvent, PanelPointerKind } from './panelContent'
