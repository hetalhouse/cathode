<script setup lang="ts">
/**
 * Workspace3D — the 3D stage as a demo tab: a workspace of live panels — a grid, a candle chart, a wall of mini charts, a gauge, a log — hung in one three.js scene above a floor grid,
 * with the camera as the interface. Scroll to zoom in and out, drag to orbit, □ to EXPAND a panel (the camera flies in to fill the view, and back), Overview to zoom the whole workspace
 * out until everything is in frame, Recenter to go home, ⟳ Rotate to spin a full 360° round the wall; a click on a Charts-wall card opens that chart in the wall. ▶ Tour plays it for you. The look follows the demo's Theme drop-down (Default · Phosphor · Amber · Paper): the panels, the title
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
  surface: string                                // a panel's solid background
  ui: { ink: string; btnBg: string; btnBorder: string; btnInk: string; btnHoverInk: string; capBg: string; capInk: string; hint: string }
}
const LOOKS: Record<Theme, Look> = {
  paper: {
    bars: { bg: '#e6edf6', bgFocused: '#f3f7fc', line: '#b9c7da', lineFocused: '#2f6fd0', text: '#5a6b80', textFocused: '#1d2b3d', title: '#2f6fd0', titleFocused: '#1f56ad', box: '#b9c7da', boxFocused: '#8aa0bd', accent: '#1f9d66', accentText: '#0b2a1a' },
    menu: { bg: '#f8fafd', border: '#b9c7da', text: '#1d2b3d', muted: '#6b7c92', accent: '#2f6fd0', divider: '#d6dfeb', hover: 'rgba(47,111,208,0.10)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #fbfdff 0%, #eaf1fa 55%, #d3e0f1 100%)', dot: 'rgba(47,111,208,0.16)', floor: '#2f6fd0', floorAlpha: 0.55,
    panel: { curvature: 5, scanlines: false, glow: false }, up: '#16794f', down: '#c0392b', surface: '#f7fafe',
    ui: { ink: '#2f6fd0', btnBg: 'rgba(255,255,255,0.75)', btnBorder: '#b9c7da', btnInk: '#33465e', btnHoverInk: '#fff', capBg: 'rgba(31,86,173,0.92)', capInk: '#fff', hint: '#5a6b80' },
  },
  none: {
    bars: { bg: '#12122a', bgFocused: '#181840', line: '#26324a', lineFocused: '#40a0f0', text: '#6a85a8', textFocused: '#b8d0ea', title: '#40a0f0', titleFocused: '#7cc4ff', box: '#26324a', boxFocused: '#3a5a80', accent: '#00bc8c', accentText: '#e8fff6' },
    menu: { bg: '#10182a', border: '#2a3a55', text: '#c0d0e0', muted: '#6a7f96', accent: '#40a0f0', divider: '#1e2a3a', hover: 'rgba(255,255,255,0.07)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #131c33 0%, #0a1020 60%, #060a14 100%)', dot: 'rgba(64,160,240,0.14)', floor: '#40a0f0', floorAlpha: 0.5,
    panel: { curvature: 8, scanlines: true, glow: false }, up: '#00bc8c', down: '#e74c3c', surface: '#0b1322',
    ui: { ink: '#40a0f0', btnBg: 'rgba(16,24,42,0.78)', btnBorder: '#2a3a55', btnInk: '#a8c4e4', btnHoverInk: '#06101e', capBg: 'rgba(64,160,240,0.95)', capInk: '#06101e', hint: '#6a85a8' },
  },
  phosphor: {
    bars: {},   // the stage's default green-on-black bar
    menu: {},
    bg: 'radial-gradient(ellipse at 50% 30%, #0e1a22 0%, #070d12 60%, #04080b 100%)', dot: 'rgba(110,231,167,0.14)', floor: '#6ee7a7', floorAlpha: 0.5,
    panel: { curvature: 10, scanlines: true, glow: true }, up: '#6ee7a7', down: '#f87171', surface: '#050c09',
    ui: { ink: '#6ee7a7', btnBg: 'rgba(8,19,14,0.7)', btnBorder: '#2f6b4c', btnInk: '#9fd9bd', btnHoverInk: '#06150e', capBg: 'rgba(110,231,167,0.95)', capInk: '#06150e', hint: '#6fae8f' },
  },
  amber: {
    bars: { bg: '#1a1205', bgFocused: '#271a07', line: '#5e4310', lineFocused: '#ffcc33', text: '#b8883a', textFocused: '#ffd983', title: '#ffcc33', titleFocused: '#ffe08a', box: '#5e4310', boxFocused: '#8a6418', accent: '#ffcc33', accentText: '#2a1c04' },
    menu: { bg: '#1a1205', border: '#5e4310', text: '#ffd983', muted: '#b8883a', accent: '#ffcc33', divider: '#3a2a0a', hover: 'rgba(255,204,51,0.10)' },
    bg: 'radial-gradient(ellipse at 50% 30%, #20160a 0%, #120c04 60%, #0a0702 100%)', dot: 'rgba(255,204,51,0.13)', floor: '#ffb62e', floorAlpha: 0.5,
    panel: { curvature: 10, scanlines: true, glow: true }, up: '#ffcc33', down: '#d9531e', surface: '#130d04',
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

/** a click on a card of the Charts wall opens that card's chart as a pop-up in the wall (a free spot, the camera flying to it; □ flies back) */
function openWallCard(cell?: WallCell) {
  if (!stage || !cell || pressMoved) return
  const id = `wallchart-${cell.id}`
  if (stage.panels.has(id)) { void stage.expand(id); return }
  const L = look()
  const content = candleContent({ width: 560, height: 320, candles: cell.candles, overlays: cell.overlays, theme: props.theme })
  stage.addPopup({ id, title: `${cell.title} · 1h`, content, look: { curvature: L.panel.curvature, scanlines: L.panel.scanlines, vignette: false }, glow: L.panel.glow, resizable: true }, {})
}

// ── Rotate: ONE click spins the camera a full 360° around the wall — the dashboard's scene turns the same way — so you see what is BEHIND it: the floor that stretches away behind the wall ─────────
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
/** the floor behind the wall comes up to full strength as the camera swings round to the side / back */
function updateBackMix() {
  if (!orbit || !floor) return
  ;(floor.material as THREE.ShaderMaterial).uniforms.uBack.value = smooth(0.35, 0.9, Math.abs(orbit.getAzimuthalAngle()))
}
const takeCamera = () => cancelSpin(false)   // a press / the wheel anywhere on the scene is the user taking over: the spin stops where it is (as the dashboard's scene stops auto-rotating)
function wireRotate(c: OrbitControls) { c.addEventListener('change', updateBackMix) }
// the start view is fitted to the canvas — but coming back to this tab the canvas is still laid out / measured a moment AFTER the stage is built, so a view fitted at build time can be wrong
// (too close, panels cropped). Re-fit as the size settles, until the user touches the camera.
let settleRO: ResizeObserver | null = null, settleTimer: ReturnType<typeof setTimeout> | null = null, touchedCamera = false
function stopSettling() { settleRO?.disconnect(); settleRO = null; if (settleTimer) clearTimeout(settleTimer); settleTimer = null }
function fitWhileSettling(el: HTMLElement) {
  stopSettling(); touchedCamera = false
  const refit = () => { if (touchedCamera || !stage || rotating.value) return; const p = homePose(); if (p) stage.setCameraPose(p) }
  requestAnimationFrame(() => requestAnimationFrame(refit))
  if (typeof ResizeObserver !== 'undefined') { settleRO = new ResizeObserver(() => refit()); settleRO.observe(el) }
  settleTimer = setTimeout(stopSettling, 1500)
}
// a press that travels is an orbit, not a click: the card under its release must not open
let pressAt: { x: number; y: number } | null = null, pressMoved = false
const pressDown = (e: PointerEvent) => { pressAt = { x: e.clientX, y: e.clientY }; pressMoved = false; touchedCamera = true }
const pressMove = (e: PointerEvent) => { if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 5) pressMoved = true }
function listenForTakeover(el: HTMLElement) { el.addEventListener('pointerdown', takeCamera, true); el.addEventListener('wheel', takeCamera, { capture: true, passive: true }); el.addEventListener('wheel', () => { touchedCamera = true }, { capture: true, passive: true }); el.addEventListener('pointerdown', pressDown, true); el.addEventListener('pointermove', pressMove, true) }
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
    onFocus: (id) => paintFrames(id),
    barStyle: 'cockpit', barColors: L.bars,
    onPanelActivate: (id) => { void stage!.toggleExpand(id) },   // a double-click on a title bar expands the panel (and again restores it), like □
    onPanelControl: (id, control) => {
      const p = stage!.panels.get(id)!
      if (control === 'info') { openAbout(id as PanelId); return }                                  // ⓘ: a POP-UP joins the wall in free space, and the camera zooms to it
      if (control === 'minimize') { stage!.setPanelMinimized(id, !p.minimized); return }
      if (control === 'close') { void stage!.closePanel(id); return }                              // ✕: it goes, and the view you had comes back
      void stage!.toggleExpand(id)                                                                 // □: expand (fly in to fill the view) — or, when expanded, restore the view from before
    },
  })
  // every panel (and every pop-up, which goes through addPanel) gets a thin frame, so glass has an edge
  const addPanel0 = stage.addPanel.bind(stage)
  stage.addPanel = (o) => frameOf(addPanel0(o))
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
  // start from the Overview (or where the camera was, when the theme was just switched)
  const start = keepPose ?? homePose()
  if (start) stage.setCameraPose(start)
  if (!keepPose) fitWhileSettling(el)
  tiltTimer = setInterval(() => { const v = Math.round(Math.sin(Date.now() / 4000) * 90) / 100; gaugeRef?.update({ value: v, stance: v >= 0 ? 'net long' : 'net short' }) }, 2500)   // (rounded: the read-out prints the value as given)
  ;(window as unknown as Record<string, unknown>).__ws3d = { stage, overview, recenter, tour, stopTour, openAbout, toggleRotate, spin, poseAt, rotating: () => rotating.value, get orbit() { return orbit }, get floor() { return floor }, theme: () => props.theme, layout: LAYOUT, setCaption: (t: string) => { caption.value = t },
    setTilt: (v: number) => { if (tiltTimer) clearInterval(tiltTimer); tiltTimer = null; gaugeRef?.update({ value: v, stance: v >= 0 ? 'net long' : 'net short' }) } }   // (tests + tools/capture-workspace.mjs drive the scene through it)
}

/** a thin outline round a panel — body AND title bar — in the theme's rule colour (its accent when focused), over a SOLID background in the theme's surface colour (no see-through to the scene) */
const frames = new Map<string, THREE.LineLoop>()
const backs = new Map<string, THREE.Mesh>()
const frameColor = (focused: boolean) => { const L = look(); return new THREE.Color(focused ? (L.bars.lineFocused ?? L.ui.ink) : (L.bars.line ?? L.ui.btnBorder)) }
function frameOf<T extends { id: string; group: THREE.Object3D; content: { width: number; height: number }; bar: THREE.Mesh; minimized: boolean }>(panel: T): T {
  const quad = new THREE.BufferGeometry()
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
  const line = new THREE.LineLoop(quad, new THREE.LineBasicMaterial({ color: frameColor(stage?.focusedId === panel.id), depthWrite: false, toneMapped: false }))
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: look().surface, toneMapped: false }))   // opaque: drawn before (under) the panel's own pixels
  back.position.z = -0.004
  const fit = () => {   // re-fitted every draw, so a resize drag is followed live
    const sx = panel.content.width / stage!.pxPerUnit, sy = panel.content.height / stage!.pxPerUnit
    const bw = panel as unknown as { body: THREE.Mesh }
    if (back.scale.x !== sx || back.scale.y !== sy) { back.scale.set(sx, sy, 1); back.updateMatrixWorld(true) }
    back.visible = !panel.minimized; back.renderOrder = bw.body.renderOrder - 0.5
    const bh = (panel.bar.geometry as THREE.PlaneGeometry).parameters.height
    const h = panel.minimized ? bh : sy + bh, y = panel.minimized ? sy / 2 + bh / 2 : bh / 2
    if (line.scale.x !== sx || line.scale.y !== h || line.position.y !== y) { line.scale.set(sx, h, 1); line.position.y = y; line.updateMatrixWorld(true) }
  }
  fit(); line.onBeforeRender = fit; line.frustumCulled = false; line.position.z = 0.002   // a hair in front of the plane
  back.frustumCulled = false; back.onBeforeRender = fit
  panel.group.add(back, line); frames.set(panel.id, line); backs.set(panel.id, back)
  return panel
}
function paintFrames(focusedId: string | null) {
  for (const [id, l] of frames) { if (!stage?.panels.has(id)) { l.geometry.dispose(); frames.delete(id); backs.get(id)?.geometry.dispose(); backs.delete(id); continue } ;(l.material as THREE.LineBasicMaterial).color.copy(frameColor(id === focusedId)) }
  stage?.invalidate()
}
function teardown() { stopSettling(); frames.clear(); backs.clear(); if (tiltTimer) clearInterval(tiltTimer); tiltTimer = null; if (floor) { floor.geometry.dispose(); (floor.material as THREE.Material).dispose() } floor = null; spinToken++; rotating.value = false; orbit = null; dropTakeover(host.value); stage?.dispose(); stage = null; gaugeRef = null }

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
// a phone: the wall of five panels fitted to a portrait screen is a strip too small to read, so the start view is the chart panel itself (two fingers pan / pinch, Overview shows it all)
const compactMQ = typeof matchMedia !== 'undefined' ? matchMedia('(max-width: 640px)') : null
const compact = () => !!compactMQ?.matches
/** every panel in frame (the Overview) */
function wallPose(): StageCameraPose | null {
  const p = stage?.framePose(undefined, { margin: 0.12 })
  if (!p) return null
  const DROP = 0.17                                    // world units: the camera (and its look-at point) move DOWN, so the panels move UP the screen
  return { position: [p.position[0], p.position[1] - DROP, p.position[2]], target: [p.target[0], p.target[1] - DROP, p.target[2]] }
}
/** zoom the whole workspace OUT until every panel is in frame */
/** the start view: the whole wall — on a phone, the chart panel */
function homePose(): StageCameraPose | null { return compact() ? stage?.facingPose('candle', { margin: 0.04 }) ?? null : wallPose() }
function overview() { cancelSpin(false); const p = wallPose(); if (p) void stage!.flyTo(p, 800) }
/** back to the start: the overview, level and centred */
function recenter() { cancelSpin(false); if (stage?.expandedId) void stage.unexpand(); else { const p = homePose(); if (p) void stage!.flyTo(p, 800) } }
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
    { text: 'Rotate — a full 360° spin round the wall', run: () => spin(true), hold: 400 },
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
// a theme change rebuilds the stage (every panel's content is drawn in the new look) — and carries over what the user did: the camera, every panel's position + SIZE + collapsed state,
// and an expanded panel (with the way back from it), so □ still restores the view you had
watch(() => props.theme, () => {
  if (!stage) return
  const pose = stage.getCameraPose(), layout = stage.getLayout(), expansion = stage.expansion
  stopTour(); teardown(); build(pose)
  if (!stage) return
  const have = (id: string) => stage!.panels.has(id)
  stage.applyLayout(Object.fromEntries(Object.entries(layout).filter(([id]) => have(id))))
  if (expansion && have(expansion.id)) stage.restoreExpansion(expansion.id, expansion.pose)
  else if (expansion) stage.setCameraPose(expansion.pose)   // (a pop-up is not rebuilt: its expansion ends, back to the view from before it)
})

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
      <button class="ws3d-btn" :class="{ on: rotating }" :aria-pressed="rotating" title="Spin the camera a full 360° around the wall (a drag or the wheel takes the camera back; click again to stop)" @click="toggleRotate">{{ rotating ? '■ Spin' : '⟳ Rotate' }}</button>
      <button class="ws3d-btn" :class="{ on: touring }" title="Play a tour: zoom out, fly in on a panel and out again, a pop-up joining the wall, a sweep around it" @click="tour">{{ touring ? '■ Stop' : '▶ Tour' }}</button>
    </div>
    <div v-if="caption" class="ws3d-caption" role="status">{{ caption }}</div>
    <div v-if="!caption" class="ws3d-hint ws3d-hint-touch">drag to <b>orbit</b> · pinch to <b>zoom</b> · two fingers to <b>pan</b> · <b>□</b> expands a panel · <b>ⓘ</b> help</div>
    <div class="ws3d-hint ws3d-hint-desk">scroll to <b>zoom</b> · drag to <b>orbit</b> · <b>⟳</b> spins 360° round the wall · <b>□</b> expands a panel (and flies back) · <b>ⓘ</b> opens a pop-up beside it · double-click a title bar to expand it · right-click a panel (or empty space, for all of them) for the display menu · the look follows the Theme menu</div>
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
.ws3d-hint { position: absolute; left: 50%; transform: translateX(-50%); bottom: 8px; max-width: calc(100% - 24px); text-align: center; font: 11px ui-monospace, monospace; pointer-events: none; color: var(--hint); background: var(--btn-bg); padding: 3px 12px; border-radius: 12px; }
/* ── a phone: a four-button grid with real touch targets (nothing squeezed), the touch hint, no title, a readable caption ───────────────────────────────── */
.ws3d-hint-touch { display: none; }
@media (max-width: 640px) {
  .ws3d-bar { top: 8px; left: 8px; right: 8px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .ws3d-title { display: none; }
  .ws3d-btn { min-height: 42px; padding: 0 2px; font-size: 12px; white-space: nowrap; touch-action: manipulation; }
  .ws3d-hint-desk { display: none; }
  .ws3d-hint-touch { display: block; bottom: 10px; font-size: 11px; line-height: 1.5; padding: 5px 12px; }
  .ws3d-caption { white-space: normal; text-align: center; width: calc(100% - 32px); bottom: 62px; font-size: 13px; }
}
</style>
