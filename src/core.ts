// Framework-free core — `@hetalhouse/cathode/core`.
//
// The Canvas drawing code and CRT lens maths have no Vue dependency; the .vue components are a
// thin lifecycle/reactivity layer around them. Importing from here pulls in neither Vue nor the
// components, so React/Svelte/vanilla wrappers can drive the same pixels. (`three` is only needed
// by consumers that use the lens helpers to build their own shader.)

export { drawGauge, GAUGE_THEME_COLORS, GAUGE_FONT } from './CanvasGauge'
export type { GaugeItem, GaugeMark, GaugeMeter, GaugeColors, GaugeDrawOpts } from './CanvasGauge'

export {
  curvatureToStrength,
  fieldScale,
  createLensUniforms,
  writeLensUniforms,
  eventToLensUV,
  LENS_DIAMETER_PX,
  LENS_RADIUS_PX,
  LENS_ZOOM,
  LENS_FRAG_UNIFORMS,
  LENS_FRAG_FN,
  LENS_FRAG_RING,
  LENS_INACTIVE
} from './lensShader'
export type { MouseLensUV } from './lensShader'
