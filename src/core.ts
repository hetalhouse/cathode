// Framework-free core — `@hetalhouse/cathode/core`.
//
// The Canvas drawing code has no Vue dependency; the .vue components are a thin lifecycle/reactivity
// layer around it. Importing from here pulls in neither Vue, the components NOR three.js (the CRT
// lens shader imports `three` at load, so it is deliberately NOT part of this entry — a wrapper that
// wants the lens will get its own entry). React/Svelte/vanilla wrappers can drive the same pixels.

export { drawGauge, GAUGE_THEME_COLORS, GAUGE_FONT } from './CanvasGauge'
export type { GaugeItem, GaugeMark, GaugeMeter, GaugeColors, GaugeDrawOpts } from './CanvasGauge'
