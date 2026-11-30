<script setup lang="ts">
/**
 * Workspace3D — the 3D stage as a demo tab: a workspace of live panels — a grid, a candle chart, a wall of mini charts, a gauge, a log — hung in one three.js scene above a floor grid,
 * with the camera as the interface. Scroll to zoom in and out, drag to orbit, □ to EXPAND a panel (the camera flies in to fill the view, and back), Overview to zoom the whole workspace
 * out until everything is in frame, Recenter to go home, ⟳ Rotate to spin a full 360° round the wall (the 3D charts behind it come into view); the 3D candlestick charts on the floor are clickable — each opens that product's chart in the wall. ▶ Tour plays it for you. The look follows the demo's Theme drop-down (Default · Phosphor · Amber · Paper): the panels, the title
 * bars, the Display menu, the backdrop and the floor are all re-dressed live, keeping the camera where it is.
 */
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CathodeStage3D } from '../src/CathodeStage3D'
import type { StageControls, StageCameraPose, BarColors } from '../src/CathodeStage3D'
import { gridContent, gaugeContent, logContent, candleContent, candleWallContent } from '../src/panelContent'
import { candles as series, overlays, markers, wallCells } from './candleData'
import type { LogEntry } from '../src/CanvasLog'
import type { OHLCVCandle } from '../src/CanvasCandle'
import type { WallCell } from '../src/CanvasCandleWall'

type Theme = 'none' | 'phosphor' | 'amber' | 'paper'
const props = defineProps<{ theme: Theme }>()
const host = ref<HTMLDivElement | null>(null)
const caption = ref('')
const touring = ref(false)
const rotating = ref(false)

/** everything that changes with the theme: the title bars, the Display menu, the page behind the canvas, the floor, the panels' look, and the toolbar's colours */
interface Look {
  bars: Partial<BarColors>; menu: object
  bg: string; dot: string; floor: string; floorAlpha: number
  panel: { curvature: number; scanlines: boolean; glow: boolean }
  up: string; down: string
  ui: { ink: string; btnBg: string; btnBorder: string; btnInk: string; btnHoverInk: string; capBg: string; capInk: string; hint: string }
}
const LOOKS: Record<Theme, Look> = {
  paper: {
    bars: { bg: '#e6edf6', bgFocused: '#f3f7fc', line: '#b9c7da', lineFocused: '#2f6fd0', text: '#5a6b80', textFocused: '#1d2b3d', title: '#2f6fd0', titleFocused: '#1f56ad', box: '#b9c7da', boxFocused: '#8aa0bd', accent: '#1f9d66', accentText: '#0b2a1a' },
    menu: { bg: '#f8fafd', border: '#b9c7da', text: '#1d2b3d', muted: '#6b7c92', accent: '#2f6fd0', divider: '#d6dfeb', hover: 'rgba(47,111,208,0.10)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #fbfdff 0%, #eaf1fa 55%, #d3e0f1 100%)', dot: 'rgba(47,111,208,0.16)', floor: '#2f6fd0', floorAlpha: 0.55,
    panel: { curvature: 5, scanlines: false, glow: false }, up: '#16794f', down: '#c0392b',
    ui: { ink: '#2f6fd0', btnBg: 'rgba(255,255,255,0.75)', btnBorder: '#b9c7da', btnInk: '#33465e', btnHoverInk: '#fff', capBg: 'rgba(31,86,173,0.92)', capInk: '#fff', hint: '#5a6b80' },
  },
  none: {
    bars: { bg: '#12122a', bgFocused: '#181840', line: '#26324a', lineFocused: '#40a0f0', text: '#6a85a8', textFocused: '#b8d0ea', title: '#40a0f0', titleFocused: '#7cc4ff', box: '#26324a', boxFocused: '#3a5a80', accent: '#00bc8c', accentText: '#e8fff6' },
    menu: { bg: '#10182a', border: '#2a3a55', text: '#c0d0e0', muted: '#6a7f96', accent: '#40a0f0', divider: '#1e2a3a', hover: 'rgba(255,255,255,0.07)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #131c33 0%, #0a1020 60%, #060a14 100%)', dot: 'rgba(64,160,240,0.14)', floor: '#40a0f0', floorAlpha: 0.5,
    panel: { curvature: 8, scanlines: true, glow: false }, up: '#00bc8c', down: '#e74c3c',
    ui: { ink: '#40a0f0', btnBg: 'rgba(16,24,42,0.78)', btnBorder: '#2a3a55', btnInk: '#a8c4e4', btnHoverInk: '#06101e', capBg: 'rgba(64,160,240,0.95)', capInk: '#06101e', hint: '#6a85a8' },
  },
  phosphor: {
    bars: {},   // the stage's default green-on-black bar
    menu: {},
    bg: 'radial-gradient(ellipse at 50% 30%, #0e1a22 0%, #070d12 60%, #04080b 100%)', dot: 'rgba(110,231,167,0.14)', floor: '#6ee7a7', floorAlpha: 0.5,
    panel: { curvature: 10, scanlines: true, glow: true }, up: '#6ee7a7', down: '#f87171',
    ui: { ink: '#6ee7a7', btnBg: 'rgba(8,19,14,0.7)', btnBorder: '#2f6b4c', btnInk: '#9fd9bd', btnHoverInk: '#06150e', capBg: 'rgba(110,231,167,0.95)', capInk: '#06150e', hint: '#6fae8f' },
  },
  amber: {
    bars: { bg: '#1a1205', bgFocused: '#271a07', line: '#5e4310', lineFocused: '#ffcc33', text: '#b8883a', textFocused: '#ffd983', title: '#ffcc33', titleFocused: '#ffe08a', box: '#5e4310', boxFocused: '#8a6418', accent: '#ffcc33', accentText: '#2a1c04' },
    menu: { bg: '#1a1205', border: '#5e4310', text: '#ffd983', muted: '#b8883a', accent: '#ffcc33', divider: '#3a2a0a', hover: 'rgba(255,204,51,0.10)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #20160a 0%, #120c04 60%, #0a0702 100%)', dot: 'rgba(255,204,51,0.13)', floor: '#ffb62e', floorAlpha: 0.5,
    panel: { curvature: 10, scanlines: true, glow: true }, up: '#ffcc33', down: '#d9531e',
    ui: { ink: '#ffcc33', btnBg: 'rgba(26,18,5,0.78)', btnBorder: '#5e4310', btnInk: '#e0b560', btnHoverInk: '#1a1205', capBg: 'rgba(255,204,51,0.95)', capInk: '#1a1205', hint: '#b8883a' },
  },
}
const look = () => LOOKS[props.theme]
/** the toolbar's colours as CSS variables on the root */
const rootStyle = () => { const L = look(); return { '--bg': L.bg, '--dot': L.dot, '--ink': L.ui.ink, '--btn-bg': L.ui.btnBg, '--btn-border': L.ui.btnBorder, '--btn-ink': L.ui.btnInk, '--btn-hover-ink': L.ui.btnHoverInk, '--cap-bg': L.ui.capBg, '--cap-ink': L.ui.capInk, '--hint': L.ui.hint } }

// ── data ──────────────────────────────────────────────────────────────────────
const PRODUCTS = ['BTC-USD', 'ETH-USD', 'SOL-USD', 'AVAX-USD', 'LINK-USD', 'DOGE-USD', 'ADA-USD', 'XRP-USD']
const trades = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, product: PRODUCTS[i % PRODUCTS.length], side: i % 3 === 0 ? 'short' : 'long', pnl: Math.round(Math.sin(i * 1.7) * 480) / 10, size: 100 + ((i * 37) % 900) }))
const T0 = Date.UTC(2026, 10, 22, 14, 0, 0)
const LEVELS: NonNullable<LogEntry['level']>[] = ['info', 'info', 'success', 'warn', 'debug', 'info']
const logEntries: LogEntry[] = Array.from({ length: 60 }, (_, i) => ({ ts: T0 + i * 7_000, level: LEVELS[i % LEVELS.length], text: `scanner cycle ${i * 3} complete — ${i % 5} candidates passed the filter` }))
const hhmm = (ts: number | string) => { const d = new Date(ts as number); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}` }

// ── the layout: each panel's rectangle in stage px (title bar included), like a 2D workspace ─────────────────────
const BAR = 26
const LAYOUT = {
  trades: { x: 0,    y: 0,   w: 560, h: 320, title: 'Open positions' },
  candle: { x: 580,  y: 0,   w: 600, h: 320, title: 'BTC-USD · 1h' },
  tilt:   { x: 1200, y: 0,   w: 340, h: 320, title: 'Net tilt' },
  wall:   { x: 0,    y: 370, w: 740, h: 320, title: 'Charts' },
  log:    { x: 760,  y: 370, w: 780, h: 320, title: 'Monitor log' },
} as const
type PanelId = keyof typeof LAYOUT
const TOTAL_W = 1540, TOTAL_H = 370 + 320 + BAR

let stage: CathodeStage3D | null = null
let tiltTimer: ReturnType<typeof setInterval> | null = null
let gaugeRef: ReturnType<typeof gaugeContent> | null = null
let tourToken = 0

let floor: THREE.Mesh | null = null
let orbit: OrbitControls | null = null
let scape: THREE.Group | null = null
let scapeTimer: ReturnType<typeof setInterval> | null = null

/** a grid on the ground under the panels (the dashboard's scape has one): fine + major lines, fading out with distance — a shader, so the lines stay one pixel wide at any zoom */
function makeFloor(color: string, alpha: number, y: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha }, uCell: { value: 0.3 }, uFar: { value: 20 }, uBack: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: `
      varying vec3 vP; uniform vec3 uColor; uniform float uAlpha; uniform float uCell; uniform float uFar; uniform float uBack;
      float lines(vec2 p, float cell) { vec2 c = p / cell; vec2 g = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2(1e-4)); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main() {
        float minor = lines(vP.xz, uCell), major = lines(vP.xz, uCell * 5.0);
        float fade = smoothstep(uFar, 1.5, length(vP.xz));
        // seen from the front, only IN FRONT of the panels (a ledge they hover over) — never behind their glass, where it would cross their text; as the camera swings round to the side / back (uBack → 1) the whole floor appears
        float front = max(smoothstep(0.0, 0.4, vP.z), max(uBack, 0.5));   // (behind the wall it is always there, fainter; it comes up to full as the camera swings round)
        float a = max(minor * 0.55, major) * fade * front * uAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  })
  const m = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat)
  m.rotation.x = -Math.PI / 2
  m.position.set(0, y, -10)
  m.renderOrder = -10                    // under every panel
  m.name = 'floor'
  return m
}

// ── the SKYLINE: real 3D candlestick charts standing on the floor BEHIND the wall — lit, with depth, every candle a box. Hover one, click it: that product's chart opens as a
//    pop-up in the wall (the camera flies to it; □ flies back). They are the same data the pop-up shows, ticking live. ───────────────────────────────────────────────────────────────────────────────────────────
const TICKERS = ['ADA', 'XRP', 'AAPL', 'MSFT', 'NVDA', 'TSLA', 'BNB', 'LTC', 'DOT', 'ATOM', 'UNI', 'AAVE']   // twelve, standing behind the wall (a row of six in front of it covered too much of the wall, so there is none)
const NC = 26                                       // candles in a 3D chart (the pop-up shows the longer series they are the end of)
const CW = 0.62, CH = 0.27, CD = 0.17               // a chart's footprint (w × d) and height, in world units
interface Chart3D { ticker: string; idx: number; group: THREE.Group; hit: THREE.Mesh; bodies: THREE.InstancedMesh; wicks: THREE.InstancedMesh; vols: THREE.InstancedMesh; label: THREE.Sprite; mats: THREE.Material[]; back: boolean; open: boolean; candles: OHLCVCandle[] }
const charts: Chart3D[] = []
const popupCandles = new Map<string, ReturnType<typeof candleContent>>()      // an open product pop-up, kept current by the tick
/** a deterministic candle series per product (so the 3D chart and its pop-up always show the same data) */
function makeCandles(idx: number, n: number): OHLCVCandle[] {
  let seed = 7919 * (idx + 3), px = 80 + (idx * 37) % 120
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const out: OHLCVCandle[] = []
  const t0 = Date.UTC(2026, 10, 1)
  for (let i = 0; i < n; i++) {
    const open = px, drift = (Math.sin(i / (7 + idx % 5)) * 0.9 + (rnd() - 0.48) * 1.6) * px * 0.012
    const close = Math.max(5, open + drift), high = Math.max(open, close) * (1 + rnd() * 0.006), low = Math.min(open, close) * (1 - rnd() * 0.006)
    out.push({ start: t0 + i * 3_600_000, open, high, low, close, volume: 800 + Math.round(rnd() * 2200) }); px = close
  }
  return out
}
const tmp = new THREE.Object3D(), colUp = new THREE.Color(), colDn = new THREE.Color()
/** write a chart's candles into its instanced boxes: bodies (open→close), wicks (low→high), and a row of volume bars along the front */
function layoutChart(ch: Chart3D, L: Look) {
  const c = ch.candles.slice(-NC)
  const lo = Math.min(...c.map((k) => k.low)), hi = Math.max(...c.map((k) => k.high)), span = Math.max(1e-6, hi - lo), vmax = Math.max(...c.map((k) => k.volume))
  const Y = (v: number) => 0.03 + ((v - lo) / span) * (CH - 0.04)
  const step = CW / NC, bw = step * 0.62
  colUp.set(L.up); colDn.set(L.down)
  c.forEach((k, i) => {
    const x = -CW / 2 + (i + 0.5) * step, up = k.close >= k.open, y0 = Y(Math.min(k.open, k.close)), y1 = Y(Math.max(k.open, k.close))
    tmp.rotation.set(0, 0, 0)
    tmp.position.set(x, (y0 + y1) / 2, 0); tmp.scale.set(bw, Math.max(0.008, y1 - y0), CD * 0.55); tmp.updateMatrix(); ch.bodies.setMatrixAt(i, tmp.matrix); ch.bodies.setColorAt(i, up ? colUp : colDn)
    const w0 = Y(k.low), w1 = Y(k.high)
    tmp.position.set(x, (w0 + w1) / 2, 0); tmp.scale.set(0.0055, Math.max(0.006, w1 - w0), 0.0055); tmp.updateMatrix(); ch.wicks.setMatrixAt(i, tmp.matrix); ch.wicks.setColorAt(i, up ? colUp : colDn)
    const vh = 0.012 + (k.volume / vmax) * 0.07
    tmp.position.set(x, 0.014 + vh / 2, CD * 0.5); tmp.scale.set(bw, vh, CD * 0.16); tmp.updateMatrix(); ch.vols.setMatrixAt(i, tmp.matrix); ch.vols.setColorAt(i, up ? colUp : colDn)
  })
  for (const m of [ch.bodies, ch.wicks, ch.vols]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true }
}
function labelSprite(text: string, paper: boolean) {
  const lc = document.createElement('canvas'); lc.width = 192; lc.height = 56
  const lx = lc.getContext('2d')!; lx.font = '700 34px ui-monospace, monospace'; lx.textAlign = 'center'; lx.fillStyle = paper ? '#1d2b3d' : '#d6e8f6'; lx.fillText(text, 96, 40)
  const tex = new THREE.CanvasTexture(lc); tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
  const sp = new THREE.Sprite(mat); sp.scale.set(0.2, 0.058, 1)
  return sp
}
function makeSkyline(L: Look, floorY: number): THREE.Group {
  const g = new THREE.Group(); g.name = 'scape'
  const paper = props.theme === 'paper'
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1), plateGeo = new THREE.BoxGeometry(CW + 0.07, 0.016, CD + 0.07), hitGeo = new THREE.BoxGeometry(CW + 0.08, CH + 0.12, CD + 0.08)
  skylineGeo.push(bodyGeo, plateGeo, hitGeo)
  TICKERS.forEach((ticker, idx) => {
    const back = true, k = idx
    const group = new THREE.Group()
    { const r = Math.floor(k / 6), c = k % 6; group.position.set((c - 2.5) * 0.9 + (r % 2) * 0.22, floorY, -0.95 - r * 0.7); group.rotation.y = Math.PI }   // turned to face the way you look at them from behind
    const mats: THREE.Material[] = []
    const mk = (extra: object = {}) => { const m = new THREE.MeshLambertMaterial({ transparent: true, opacity: back ? 0 : 1, ...extra }); mats.push(m); return m }
    const open = idx % 4 === 0
    const plate = new THREE.Mesh(plateGeo, mk({ color: paper ? '#e4edf8' : '#0d1727' })); plate.position.y = 0.008
    const edge = new THREE.Mesh(plateGeo, mk({ color: open ? L.up : (paper ? '#9db4d2' : '#2a3d58') })); edge.scale.set(1.04, 0.5, 1.12); edge.position.y = 0.004   // a rim; accent for an open position
    const bodies = new THREE.InstancedMesh(bodyGeo, mk(), NC), wicks = new THREE.InstancedMesh(bodyGeo, mk(), NC), vols = new THREE.InstancedMesh(bodyGeo, mk({ opacity: back ? 0 : 0.75 }), NC)
    for (const m of [bodies, wicks, vols]) m.frustumCulled = false
    const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = (CH + 0.12) / 2
    const label = labelSprite(ticker, paper); label.position.set(0, 0.045, CD / 2 + 0.17); mats.push(label.material)   // on the floor in front of the chart: never up over the panels
    if (back) (label.material as THREE.SpriteMaterial).opacity = 0
    group.add(plate, edge, bodies, wicks, vols, hit, label)
    const ch: Chart3D = { ticker, idx, group, hit, bodies, wicks, vols, label, mats, back, open, candles: makeCandles(idx, 120) }
    hit.userData.chart = ticker
    layoutChart(ch, L)
    charts.push(ch); g.add(group)
    if (back) group.visible = false
  })
  return g
}
const skylineGeo: THREE.BufferGeometry[] = []
function disposeScape() {
  if (scapeTimer) clearInterval(scapeTimer); scapeTimer = null
  for (const ch of charts) { for (const m of ch.mats) { (m as THREE.SpriteMaterial).map?.dispose(); m.dispose() }; ch.bodies.dispose(); ch.wicks.dispose(); ch.vols.dispose(); (ch.hit.material as THREE.Material).dispose() }
  for (const g of skylineGeo) g.dispose()
  skylineGeo.length = 0
  scape?.removeFromParent(); scape = null; charts.length = 0; popupCandles.clear()
  for (const l of lights) l.removeFromParent()
  lights.length = 0
}
const lights: THREE.Light[] = []

// ── hover + click: the charts are the one thing in the scene that is not a panel, so they get their own ray (a press that lands on a panel is the panel's) ───────────────────────────────────────────────
const hovered = ref<string | null>(null)
const chartHint = ref('')
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
function chartAt(cx: number, cy: number): Chart3D | null {
  if (!stage || !scape) return null
  const r = stage.canvas.getBoundingClientRect()
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
  ray.setFromCamera(ndc, stage.camera)
  const live = charts.filter((c) => c.group.visible)
  const hit = ray.intersectObjects(live.map((c) => c.hit), false)[0]
  if (!hit) return null
  // a panel NEARER than the chart along the ray keeps the press (the wall is in front of the charts behind it) — one behind the chart does not (from behind, the wall is farther than the skyline)
  const panelHit = ray.intersectObjects([...stage.panels.values()].filter((p) => p.group.visible).flatMap((p) => (p.minimized ? [p.bar] : [p.body, p.bar])), false)[0]
  if (panelHit && panelHit.distance < hit.distance) return null
  return live.find((c) => c.hit === hit.object) ?? null
}
function setHover(ch: Chart3D | null) {
  const t = ch?.ticker ?? null
  if (t === hovered.value) return
  const was = charts.find((c) => c.ticker === hovered.value)
  if (was) { was.group.scale.setScalar(1); was.label.scale.set(0.2, 0.058, 1) }
  hovered.value = t
  chartHint.value = t ? `${t}-USD — click to open its chart in the wall` : ''
  if (ch) { ch.group.scale.setScalar(1.07); ch.label.scale.set(0.24, 0.07, 1) }
  const cv = stage?.canvas; if (cv) cv.style.cursor = t ? 'pointer' : ''
  stage?.invalidate()
}
let downAt: { x: number; y: number } | null = null
const onMove = (e: PointerEvent) => { if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5) setHover(chartAt(e.clientX, e.clientY)) }
const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY } }
const onUp = (e: PointerEvent) => {
  const d = downAt; downAt = null
  if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return          // a drag is an orbit, not a click
  const ch = chartAt(e.clientX, e.clientY)
  if (ch) { setHover(null); openChart(ch.ticker) }
}
function listenForCharts(el: HTMLElement) { el.addEventListener('pointermove', onMove); el.addEventListener('pointerdown', onDown, true); el.addEventListener('pointerup', onUp) }
function dropCharts(el: HTMLElement | null) { el?.removeEventListener('pointermove', onMove); el?.removeEventListener('pointerdown', onDown, true); el?.removeEventListener('pointerup', onUp) }

/** a product's chart as a pop-up in the wall: the same candles as the 3D chart (the longer series), in the wall's free spot, the camera flying to it */
function openChart(ticker: string) {
  if (!stage) return
  const ch = charts.find((c) => c.ticker === ticker); if (!ch) return
  const id = `chart-${ticker}`
  if (stage.panels.has(id)) { void stage.expand(id); return }
  const L = look()
  const content = candleContent({ width: 560, height: 320, candles: ch.candles, theme: props.theme })
  popupCandles.set(id, content)
  stage.addPopup({ id, title: `${ticker}-USD · 1h`, content, look: { curvature: L.panel.curvature, scanlines: L.panel.scanlines, vignette: false }, glow: L.panel.glow, resizable: true }, {})
}
/** a new price every few seconds: each 3D chart grows a candle (and an open pop-up's chart with it) */
/** a click on a card of the Charts wall opens that card's chart as a pop-up in the wall (a free spot, the camera flying to it; □ flies back) */
function openWallCard(cell?: WallCell) {
  if (!stage || !cell || pressMoved) return
  const id = `wallchart-${cell.id}`
  if (stage.panels.has(id)) { void stage.expand(id); return }
  const L = look()
  const content = candleContent({ width: 560, height: 320, candles: cell.candles, overlays: cell.overlays, theme: props.theme })
  stage.addPopup({ id, title: `${cell.title} · 1h`, content, look: { curvature: L.panel.curvature, scanlines: L.panel.scanlines, vignette: false }, glow: L.panel.glow, resizable: true }, {})
}
function tickCharts(L: Look) {
  for (const ch of charts) {
    const last = ch.candles[ch.candles.length - 1], open = last.close, drift = (Math.random() - 0.48) * open * 0.012
    const close = Math.max(5, open + drift)
    ch.candles.push({ start: last.start + 3_600_000, open, close, high: Math.max(open, close) * (1 + Math.random() * 0.005), low: Math.min(open, close) * (1 - Math.random() * 0.005), volume: 800 + Math.round(Math.random() * 2200) })
    if (ch.candles.length > 160) ch.candles.shift()
    layoutChart(ch, L)
    const pop = popupCandles.get(`chart-${ch.ticker}`)
    if (pop) { if (stage?.panels.has(`chart-${ch.ticker}`)) pop.update({ candles: ch.candles }); else popupCandles.delete(`chart-${ch.ticker}`) }
  }
  stage?.invalidate()
}

// ── Rotate: ONE click spins the camera a full 360° around the wall — the dashboard's scene turns the same way — so you see what is BEHIND it: the chart tiles and the floor that stretch away behind the wall ─────────
const SPIN_MS = 9000
let spinToken = 0
let spinStart: StageCameraPose | null = null
/** the camera pose `start` turned by `theta` about the vertical axis through the wall's centre (the origin) — looking at the same point, from further round */
function poseAt(start: StageCameraPose, theta: number): StageCameraPose {
  const c = Math.cos(theta), sn = Math.sin(theta)
  const rot = (p: [number, number, number]): [number, number, number] => [p[0] * c + p[2] * sn, p[1], -p[0] * sn + p[2] * c]
  return { position: rot(start.position), target: rot(start.target) }
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** what is behind the wall shows as the camera swings away from straight-on: the floor behind it, and the charts standing there (seen from the front they would show through the panels' glass) */
function updateBackMix() {
  if (!orbit || !floor || !scape) return
  const m = smooth(0.35, 0.9, Math.abs(orbit.getAzimuthalAngle()))
  ;(floor.material as THREE.ShaderMaterial).uniforms.uBack.value = m
  for (const ch of charts) if (ch.back) { ch.group.visible = m > 0.01; for (const mat of ch.mats) mat.opacity = m * (mat === ch.vols.material ? 0.75 : 1) }
  if (m < 0.5 && hovered.value && charts.find((c) => c.ticker === hovered.value)?.back) setHover(null)
}
const takeCamera = () => cancelSpin(false)   // a press / the wheel anywhere on the scene is the user taking over: the spin stops where it is (as the dashboard's scene stops auto-rotating)
function wireRotate(c: OrbitControls) { c.addEventListener('change', updateBackMix) }
// a press that travels is an orbit, not a click: the card under its release must not open
let pressAt: { x: number; y: number } | null = null, pressMoved = false
const pressDown = (e: PointerEvent) => { pressAt = { x: e.clientX, y: e.clientY }; pressMoved = false }
const pressMove = (e: PointerEvent) => { if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 5) pressMoved = true }
function listenForTakeover(el: HTMLElement) { el.addEventListener('pointerdown', takeCamera, true); el.addEventListener('wheel', takeCamera, { capture: true, passive: true }); el.addEventListener('pointerdown', pressDown, true); el.addEventListener('pointermove', pressMove, true) }
function dropTakeover(el: HTMLElement | null) { el?.removeEventListener('pointerdown', takeCamera, true); el?.removeEventListener('wheel', takeCamera, true); el?.removeEventListener('pointerdown', pressDown, true); el?.removeEventListener('pointermove', pressMove, true) }
async function spin(fromTour = false): Promise<void> {
  if (!stage || rotating.value) return
  if (!fromTour) stopTour()
  if (stage.expandedId) await stage.unexpand(undefined, { ms: 500 })
  const start = spinStart = stage.getCameraPose()
  const me = ++spinToken
  rotating.value = true
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      if (spinToken !== me || !stage) { resolve(); return }
      const k = Math.min(1, (now - t0) / SPIN_MS), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2   // ease in and out: it starts and ends gently
      stage.setCameraPose(poseAt(start, e * Math.PI * 2))
      if (k < 1) requestAnimationFrame(step); else resolve()
    }
    requestAnimationFrame(step)
  })
  if (spinToken === me && stage) { stage.setCameraPose(start); rotating.value = false; updateBackMix() }   // a full turn lands exactly where it began
}
/** stop a spin in progress; `back` flies the camera home to where the spin began (a Stop), otherwise it stays where it is (the user took the camera, or something else is about to move it) */
function cancelSpin(back: boolean) {
  if (!rotating.value) return
  spinToken++; rotating.value = false
  if (back && spinStart && stage) void stage.flyTo(spinStart, 700)
}
function toggleRotate() { if (rotating.value) cancelSpin(true); else void spin() }

function build(keepPose: StageCameraPose | null) {
  const el = host.value!
  const L = look()
  const theme = props.theme
  stage = new CathodeStage3D({
    container: el, transparent: true,
    controls: (camera, dom) => { const c = new OrbitControls(camera, dom); c.enableDamping = true; c.minDistance = 0.4; c.maxDistance = 16; c.zoomSpeed = 0.9; orbit = c; wireRotate(c); return c as unknown as StageControls },
    cameraPosition: [0, 0, 6],
    displayMenu: { colors: L.menu },
    barStyle: 'cockpit', barColors: L.bars,
    onCursor: (c) => { const cv = stage?.canvas; if (cv) cv.style.cursor = hovered.value ? 'pointer' : c },
    onPanelActivate: (id) => { const p = stage!.facingPose(id, { margin: 0.04 }); if (p) void stage!.flyTo(p, 650) },
    onPanelControl: (id, control) => {
      const p = stage!.panels.get(id)!
      if (control === 'info') { openAbout(id as PanelId); return }                                  // ⓘ: a POP-UP joins the wall in free space, and the camera zooms to it
      if (control === 'minimize') { stage!.setPanelMinimized(id, !p.minimized); return }
      if (control === 'close') { void stage!.closePanel(id); return }                              // ✕: it goes, and the view you had comes back
      void stage!.toggleExpand(id)                                                                 // □: expand (fly in to fill the view) — or, when expanded, restore the view from before
    },
  })
  const panelLook = { curvature: L.panel.curvature, scanlines: L.panel.scanlines, vignette: false }
  const glow = L.panel.glow
  const ppu = stage.pxPerUnit
  const at = (id: PanelId) => { const r = LAYOUT[id]; return [(r.x + r.w / 2 - TOTAL_W / 2) / ppu, -((r.y + BAR + r.h / 2) - TOTAL_H / 2) / ppu, 0] as [number, number, number] }
  const add = (id: PanelId, content: Parameters<CathodeStage3D['addPanel']>[0]['content'], extra: object = {}) =>
    stage!.addPanel({ id, title: LAYOUT[id].title, content, position: at(id), look: panelLook, glow, controls: ['info', 'minimize', 'maximize'], resizable: true, ...extra })

  add('trades', gridContent({ width: LAYOUT.trades.w, height: LAYOUT.trades.h, theme, rowData: trades, columnDefs: [
    { field: 'id', headerName: 'ID', width: 60, sortable: true }, { field: 'product', headerName: 'Product', width: 130, sortable: true, filter: true },
    { field: 'side', headerName: 'Side', width: 90, sortable: true },
    { field: 'pnl', headerName: 'P&L %', width: 110, sortable: true, cellStyle: (p: { value: number }) => ({ color: p.value >= 0 ? L.up : L.down }) },
    { field: 'size', headerName: 'Size', width: 100, sortable: true },
  ], rowHeight: 24 }))
  add('candle', candleContent({ width: LAYOUT.candle.w, height: LAYOUT.candle.h, candles: series, overlays, markers, theme }))
  gaugeRef = gaugeContent({ width: LAYOUT.tilt.w, height: LAYOUT.tilt.h, theme, value: 0.62, min: -1, max: 1, stance: 'net long', sub: '5 long · 3 short · 9 flat', leftLabel: 'SHORT', rightLabel: 'LONG', sideLetters: ['S', 'L'],
    caption: 'tilt of the book', note: 'a gauge, in the same scene',
    items: [{ label: 'BTC', side: 'right', value: '+2.1%', tone: 'up' }, { label: 'ETH', side: 'right', value: '+0.8%', tone: 'up' }, { label: 'XRP', side: 'left', value: '−1.4%', tone: 'down' }] })
  add('tilt', gaugeRef)
  const cells = wallCells(9)
  add('wall', candleWallContent({ width: LAYOUT.wall.w, height: LAYOUT.wall.h, cells, theme, onCellClick: (id) => openWallCard(cells.find((c) => c.id === id)) }))
  add('log', logContent({ width: LAYOUT.log.w, height: LAYOUT.log.h, entries: logEntries, theme, formatTs: hhmm }))

  // the floor grid, just below the lowest panel
  floor = makeFloor(L.floor, L.floorAlpha, -(TOTAL_H / 2) / ppu - 0.12)
  stage.scene.add(floor)
  listenForTakeover(el)
  const amb = new THREE.AmbientLight(0xffffff, props.theme === 'paper' ? 1.5 : 1.15), sun = new THREE.DirectionalLight(0xffffff, props.theme === 'paper' ? 1.6 : 1.9)
  sun.position.set(-1.4, 3, 2.2); lights.push(amb, sun); stage.scene.add(amb, sun)
  scape = makeSkyline(L, -(TOTAL_H / 2) / ppu - 0.12)
  stage.scene.add(scape)
  listenForCharts(el)
  scapeTimer = setInterval(() => tickCharts(L), 2600)
  // start from the Overview (or where the camera was, when the theme was just switched)
  const start = keepPose ?? homePose()
  if (start) stage.setCameraPose(start)
  tiltTimer = setInterval(() => { const v = Math.round(Math.sin(Date.now() / 4000) * 90) / 100; gaugeRef?.update({ value: v, stance: v >= 0 ? 'net long' : 'net short' }) }, 2500)   // (rounded: the read-out prints the value as given)
  ;(window as unknown as Record<string, unknown>).__ws3d = { stage, overview, recenter, tour, stopTour, openAbout, toggleRotate, spin, poseAt, rotating: () => rotating.value, get orbit() { return orbit }, openChart, charts: () => charts, hovered: () => hovered.value, chartAt: (x: number, y: number) => chartAt(x, y)?.ticker ?? null, get scape() { return scape }, get floor() { return floor }, theme: () => props.theme, layout: LAYOUT, setCaption: (t: string) => { caption.value = t },
    setTilt: (v: number) => { if (tiltTimer) clearInterval(tiltTimer); tiltTimer = null; gaugeRef?.update({ value: v, stance: v >= 0 ? 'net long' : 'net short' }) } }   // (tests + tools/capture-workspace.mjs drive the scene through it)
}

function teardown() { if (tiltTimer) clearInterval(tiltTimer); tiltTimer = null; if (floor) { floor.geometry.dispose(); (floor.material as THREE.Material).dispose() } floor = null; disposeScape(); spinToken++; rotating.value = false; orbit = null; dropTakeover(host.value); dropCharts(host.value); hovered.value = null; chartHint.value = ''; stage?.dispose(); stage = null; gaugeRef = null }

// ⓘ on a panel: what it is — a POP-UP that joins the wall in a free spot beside it (never over another panel), then the camera zooms to it; □ on the pop-up flies back, ✕ closes it
const INFO: Record<PanelId, string[]> = {
  trades: ['A sortable, filterable canvas grid.', 'Click a header to sort; the funnel opens a filter you type into — there is no DOM input in 3D.', 'Rows are real data: select, copy as TSV, double-click to open.'],
  candle: ['A three.js candlestick chart.', 'Wheel zooms the series, drag pans, hover shows the crosshair and the OHLCV strip.', 'Overlays (Bollinger band, SMA50), a live price line and trade markers.'],
  tilt: ['A bipolar gauge.', 'The needle eases to each new reading; the figure and stance follow it.'],
  wall: ['A wall of mini charts drawn into ONE surface.', 'Hover rings a card, a click reports it, the wheel scrolls the wall.', 'Open positions are framed, with their P&L and entry line.'],
  log: ['A scrolling console.', 'Follows the tail until you scroll up; select and copy lines.'],
}
function openAbout(id: PanelId) {
  if (!stage) return
  const pid = `about-${id}`
  if (stage.panels.has(pid)) { void stage.expand(pid); return }          // already open: just fly to it
  const L = look()
  const entries: LogEntry[] = INFO[id].map((text) => ({ text, level: 'info' as const }))
  const content = logContent({ width: 520, height: 220, entries, theme: props.theme, showTimestamps: false })
  content.model.setScroll(0)
  stage.addPopup({ id: pid, title: `About — ${LAYOUT[id].title}`, content, look: { curvature: L.panel.curvature, scanlines: L.panel.scanlines, vignette: false }, glow: L.panel.glow, resizable: true }, { near: id })
}

// ── the zoom controls
/** the Overview pose: every panel in frame, sitting a little high in the view so the floor grid shows beneath the workspace */
function homePose(): StageCameraPose | null {
  const p = stage?.framePose(undefined, { margin: 0.12 })
  if (!p) return null
  const DROP = 0.17                                    // world units: the camera (and its look-at point) move DOWN, so the panels move UP the screen
  return { position: [p.position[0], p.position[1] - DROP, p.position[2]], target: [p.target[0], p.target[1] - DROP, p.target[2]] }
}
/** zoom the whole workspace OUT until every panel is in frame */
function overview() { cancelSpin(false); const p = homePose(); if (p) void stage!.flyTo(p, 800) }
/** back to the start: the overview, level and centred */
function recenter() { cancelSpin(false); if (stage?.expandedId) void stage.unexpand(); else overview() }
/** zoom IN on one panel until it fills the view */
async function zoomTo(id: PanelId, ms = 800) { const p = stage?.facingPose(id, { margin: 0.05 }); if (p) await stage!.flyTo(p, ms) }
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

let tourPopup: string | null = null
async function tour() {
  if (touring.value) { stopTour(); return }
  cancelSpin(false)
  touring.value = true
  const me = ++tourToken
  const alive = () => tourToken === me && !!stage
  // The tour shows the whole vocabulary: zoom OUT to the workspace, FLY IN on a panel (expand) and FLY OUT again (the view you had), a pop-up joining the wall with the camera flying to it and back, a sweep around the wall.
  const steps: { text: string; run: () => Promise<void> | void; hold: number }[] = [
    { text: 'Zoom out — the whole workspace in one view', run: () => overview(), hold: 1500 },
    { text: 'Fly in — □ expands a panel until it fills the view', run: () => stage!.expand('trades', { ms: 900 }), hold: 1500 },
    { text: 'Fly out — □ again restores the view you had', run: () => stage!.unexpand(undefined, { ms: 900 }), hold: 1300 },
    { text: 'Fly in on the chart …', run: () => stage!.expand('candle', { ms: 900 }), hold: 1400 },
    { text: '… and out again', run: () => stage!.unexpand(undefined, { ms: 900 }), hold: 1100 },
    { text: 'ⓘ opens a pop-up in the wall — the camera flies to it', run: () => { tourPopup = 'about-wall'; openAbout('wall') }, hold: 2300 },
    { text: 'Close it — and the camera flies back', run: async () => { await stage!.closePanel('about-wall', { ms: 900 }); tourPopup = null }, hold: 1200 },
    { text: 'Rotate — a full 360° spin: the 3D charts behind the wall come into view', run: () => spin(true), hold: 400 },
    { text: 'Back out to the overview', run: () => overview(), hold: 1500 },
  ]
  for (const s of steps) { if (!alive()) break; caption.value = s.text; await s.run(); await sleep(s.hold) }
  if (tourToken === me) { caption.value = ''; touring.value = false }
}
function stopTour() {
  tourToken++; touring.value = false; caption.value = ''
  cancelSpin(false)
  if (tourPopup && stage?.panels.has(tourPopup)) void stage.closePanel(tourPopup, { ms: 0 })   // a pop-up the tour opened does not outlive it
  tourPopup = null
  stage?.flyTo(stage.getCameraPose(), 0)              // (cancels the flight in progress)
  if (stage?.expandedId) void stage.unexpand(undefined, { ms: 600 })   // stopped mid fly-in: fly back out to the view from before
}

/** the Theme drop-down changed: rebuild the scene in the new look, keeping the camera where it is */
watch(() => props.theme, () => { if (!stage) return; const pose = stage.getCameraPose(); stopTour(); teardown(); build(pose) })

onMounted(() => { build(null) })
onBeforeUnmount(() => { tourToken++; teardown(); delete (window as unknown as Record<string, unknown>).__ws3d })
</script>

<template>
  <div class="ws3d" :class="`t-${theme}`" :style="rootStyle()" data-testid="ws3d">
    <div ref="host" class="ws3d-stage" />
    <div class="ws3d-bar">
      <span class="ws3d-title">3D workspace</span>
      <button class="ws3d-btn" title="Zoom the whole workspace out until every panel is in frame" @click="overview">Overview</button>
      <button class="ws3d-btn" title="Fly back to the start" @click="recenter">Recenter</button>
      <button class="ws3d-btn" :class="{ on: rotating }" :aria-pressed="rotating" title="Spin the camera a full 360° around the wall — see the charts behind it (a drag or the wheel takes the camera back; click again to stop)" @click="toggleRotate">{{ rotating ? '■ Spin' : '⟳ Rotate' }}</button>
      <button class="ws3d-btn" :class="{ on: touring }" title="Play a tour: zoom out, fly in on a panel and out again, a pop-up joining the wall, a sweep around it" @click="tour">{{ touring ? '■ Stop' : '▶ Tour' }}</button>
    </div>
    <div v-if="caption" class="ws3d-caption" role="status">{{ caption }}</div>
    <div v-else-if="chartHint" class="ws3d-charthint" role="status">{{ chartHint }}</div>
    <div class="ws3d-hint">scroll to <b>zoom</b> · drag to <b>orbit</b> · <b>⟳</b> spins 360° round the wall · <b>□</b> expands a panel (and flies back) · <b>ⓘ</b> opens a pop-up beside it · double-click a title bar to face it · right-click a panel for its display menu · the look follows the Theme menu</div>
  </div>
</template>

<style scoped>
.ws3d { position: relative; width: 100%; height: 100%; min-height: 520px; overflow: hidden; background: var(--bg); }
/* a faint dot grid on the backdrop, so the scene reads as a space behind the floor */
.ws3d::before { content: ''; position: absolute; inset: 0; pointer-events: none; background-size: 34px 34px; opacity: 0.5; background-image: radial-gradient(circle, var(--dot) 1px, transparent 1.4px); }
.ws3d-stage { position: absolute; inset: 0; }
.ws3d-bar { position: absolute; top: 10px; left: 12px; right: 12px; display: flex; gap: 6px; align-items: center; pointer-events: none; }
.ws3d-bar > * { pointer-events: auto; }
.ws3d-title { font: 700 11px ui-monospace, monospace; letter-spacing: 0.14em; text-transform: uppercase; margin-right: 8px; color: var(--ink); }
.ws3d-btn { font: 600 11px ui-monospace, monospace; padding: 5px 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--btn-border); background: var(--btn-bg); color: var(--btn-ink); }
.ws3d-btn:hover, .ws3d-btn.on { color: var(--btn-hover-ink); background: var(--ink); border-color: var(--ink); }
.ws3d-caption { position: absolute; left: 50%; bottom: 46px; transform: translateX(-50%); font: 700 14px ui-monospace, monospace; padding: 8px 16px; border-radius: 6px; pointer-events: none; white-space: nowrap; background: var(--cap-bg); color: var(--cap-ink); }
.ws3d-charthint { position: absolute; left: 50%; bottom: 62px; transform: translateX(-50%); font: 700 12px ui-monospace, monospace; padding: 5px 12px; border-radius: 6px; pointer-events: none; white-space: nowrap; background: var(--cap-bg); color: var(--cap-ink); opacity: 0.92; }
.ws3d-hint { position: absolute; left: 50%; transform: translateX(-50%); bottom: 8px; max-width: calc(100% - 24px); text-align: center; font: 11px ui-monospace, monospace; pointer-events: none; color: var(--hint); background: var(--btn-bg); padding: 3px 12px; border-radius: 12px; }
</style>
