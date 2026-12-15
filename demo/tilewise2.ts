/**
 * Tilewise 2: the same game as tilewise.html, as ONE vertical panel.
 *  - On a wide screen it is a phone-shaped app floating in the grid space: room all round, a slow float and sway, a pink glow on the floor under it.
 *  - On a phone / touch screen it is just an app: the panel fills the screen, flat, still.
 * Secondary screens (score, plays, the news, the rules) are PAGES inside the panel — ◀ ▶ or the dots — and the menu / end of a round are pop-ups drawn
 * inside it too. Nothing sits outside the panel.
 * Query: ?seed=<text> fixed puzzle · ?decoys=<n> · ?news=0|1 · ?curv=<-45..45> · ?winms=<ms the win warp plays before the result pop-up> · ?float=0 stops the float
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CathodeStage3D } from '../src/CathodeStage3D'
import type { StageControls } from '../src/CathodeStage3D'
import { BG, FLOOR_Y, createBackdrop } from './tilewise/backdrop'
import { DECK_H, DECK_W, PAGES, deckContent } from './tilewise2/deck'
import type { MenuCommand } from './tilewise2/deck'
import { createSession } from './tilewise2/session'
import { ANSWERS, VALID, difficulty } from './tilewise/game'

const q = new URLSearchParams(location.search)
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
/** "app mode": a phone or any touch-first screen. Decided once at load. */
const appMode = matchMedia('(max-width: 720px), (pointer: coarse)').matches
const curvature = Number(q.get('curv') ?? (appMode ? 0 : 10))
const WIN_MS = Number(q.get('winms') ?? 3200)
const floating = !appMode && !reduceMotion && q.get('float') !== '0'

const stage = new CathodeStage3D({
  container: document.getElementById('stage')!,
  controls: (camera, el) => {
    const c = new OrbitControls(camera, el)
    c.enableRotate = false; c.enablePan = false; c.zoomToCursor = true; c.minDistance = 0.9; c.maxDistance = 14; c.zoomSpeed = 0.8   // minDistance must stay <= 1 (the stage keeps its target 1 unit ahead)
    return c as unknown as StageControls
  },
  cameraPosition: [0, 0, 5.5],
  background: BG,
  barStyle: 'cockpit',
  barColors: {
    bg: '#10062a', bgFocused: '#1a0b3d', line: '#4a2b86', lineFocused: '#ff5ccb', text: '#b79bff', textFocused: '#f2e9ff',
    box: '#4a2b86', boxFocused: '#7a3fd0', accent: '#ff5ccb', accentText: '#fff0fb', title: '#ff9ee6', titleFocused: '#ffd0f4',
  },
})
const backdrop = createBackdrop(stage.scene, { reduceMotion })

// ── the game ──────────────────────────────────────────────────────────────────────────────────────
const session = createSession(q, onChange, onEnd, () => backdrop.pulse())
const deck = deckContent(session, {
  onRack: (a) => { if (!deck.popup) session.act(a) },
  onMenu: (cmd) => command(cmd),
  onAgain: () => { session.newPuzzle(); deck.goto(0, true) },
})
function onChange() {
  if (!session.game.over && deck.popup === 'result') deck.close()        // a new puzzle started under an open result card
  if (!session.game.over) backdrop.warp(false)
  deck.redraw()
}
function onEnd(e: 'won' | 'lost') {
  const g = session.game
  if (e === 'won') backdrop.warp(true)
  setTimeout(() => {
    if (session.game !== g) return                                       // NEW was pressed first
    backdrop.warp(false); deck.goto(0, true); deck.open('result')
  }, e === 'won' ? WIN_MS : 900)
}
const PAGE_OF: Record<string, number> = Object.fromEntries(PAGES.map((p, i) => [p.id, i]))
function command(cmd: MenuCommand) {
  if (cmd === 'view') frame()
  else if (cmd === 'new') { session.newPuzzle(); deck.goto(0) }
  else if (cmd === 'restart') { session.restart(); deck.goto(0) }
  else deck.goto(PAGE_OF[cmd])
}

// ── the panel in the grid space ───────────────────────────────────────────────────────────────────
const FRAME = '#7a3fd0'
stage.addPanel({ id: 'deck', title: 'Tilewise', content: deck, position: [0, 0.05, 0], look: { curvature }, border: appMode ? false : FRAME, controls: [], movable: false })
const panel = stage.panels.get('deck')!
const frame = () => { const p = stage.framePose(['deck'], { margin: appMode ? 0.02 : 0.22 }); if (p) void stage.flyTo(p, 800) }
frame()

// a pink glow on the grid floor under the floating phone (wide screens only)
let glow: THREE.Mesh | null = null
if (!appMode) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!, gr = x.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,92,203,0.9)'); gr.addColorStop(0.45, 'rgba(255,92,203,0.25)'); gr.addColorStop(1, 'rgba(255,92,203,0)')
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128)
  glow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.55 }))
  glow.position.set(0, FLOOR_Y + 0.02, 0); stage.scene.add(glow)
}

let lastT = performance.now()
const baseY = panel.group.position.y
const tick = (t: number) => {
  backdrop.update(Math.min(0.05, (t - lastT) / 1000)); lastT = t
  if (floating) {                                                        // a slow float and sway, like something hung in space
    const s = t / 1000
    panel.group.position.y = baseY + Math.sin(s * 0.9) * 0.03
    panel.group.rotation.y = Math.sin(s * 0.45) * 0.05
    panel.group.rotation.x = Math.sin(s * 0.6) * 0.012
    if (glow) { glow.scale.setScalar(1 + Math.sin(s * 0.9) * 0.05); (glow.material as THREE.MeshBasicMaterial).opacity = 0.5 - Math.sin(s * 0.9) * 0.08 }
  }
  stage.invalidate(); requestAnimationFrame(tick)
}
requestAnimationFrame(tick)

// ── keys ──────────────────────────────────────────────────────────────────────────────────────────
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (deck.popup) {
    if (e.key === 'Escape') deck.close()
    else if (e.key === 'Enter' && deck.popup === 'result') { e.preventDefault(); session.newPuzzle(); deck.close(); deck.goto(0, true) }
    return
  }
  if (e.key === 'Escape') { if (deck.page !== 0) deck.goto(0); else frame() }
  else if (e.key === 'ArrowRight') deck.next()
  else if (e.key === 'ArrowLeft') deck.prev()
  else if (deck.page !== 0) return
  else if (e.key === 'Enter') { e.preventDefault(); session.submit() }
  else if (e.key === 'Backspace') session.undo()
  else if (/^[a-z]$/i.test(e.key)) session.letter(e.key.toLowerCase())
})

;(window as unknown as Record<string, unknown>).__tilewise2 = {
  stage, deck, session, backdrop, appMode, frame, command, panel, get warping() { return backdrop.warping }, rules: { VALID, answers: ANSWERS, difficulty },
}
