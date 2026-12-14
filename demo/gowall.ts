/**
 * Go wall: live games from online-go.com (the list over its websocket, each game's moves polled from its public JSON record), each on its own panel, all on ONE flat vertical wall in front of the retro backdrop.
 * Zoom with the wheel/pinch; double-click a title bar (or □) to zoom to a board, again (or Esc) to go back; "Whole wall" / Esc pulls out.
 * Query: ?fixture=1 plays offline sample games instead (also the fallback if online-go.com cannot be reached) · ?n=<boards> (default 6) · ?curv=<-45..45> (default -12)
 */
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CathodeStage3D } from '../src/CathodeStage3D'
import type { StageControls } from '../src/CathodeStage3D'
import { BG, createBackdrop } from './tilewise/backdrop'
import { GoGame, fromGameData, randomMove } from './gowall/go'
import { OGS, fetchGame } from './gowall/ogs'
import type { GameRecord, ListedGame } from './gowall/ogs'
import { CELL_H, CELL_W, goBoardContent } from './gowall/board'
import type { GameView } from './gowall/board'

const q = new URLSearchParams(location.search)
const N = Math.max(1, Math.min(12, Number(q.get('n') ?? 6)))
const curvature = Number(q.get('curv') ?? -12)
const forceSample = q.get('fixture') === '1'

interface Slot { id: number | null; view: GameView; content: ReturnType<typeof goBoardContent>; sample?: { rnd: () => number; timer: number }; poll?: number }
const slots: Slot[] = Array.from({ length: N }, () => {
  const view: GameView = { game: null, status: 'connecting…', over: false }
  return { id: null, view, content: goBoardContent(() => view) }
})

// ── the stage: a flat wall, fixed straight-on, zoom only ─────────────────────────────────────────
const stage = new CathodeStage3D({
  container: document.getElementById('stage')!,
  controls: (camera, el) => {
    const c = new OrbitControls(camera, el)
    c.enableRotate = false; c.enablePan = false; c.zoomToCursor = true; c.minDistance = 0.9; c.maxDistance = 14; c.zoomSpeed = 0.8   // minDistance must stay <= 1 (the stage keeps its target 1 unit ahead)
    return c as unknown as StageControls
  },
  cameraPosition: [0, 0, 6],
  background: BG,
  barStyle: 'cockpit',
  displayMenu: true,
  onPanelActivate: (id) => facePanel(id),
  onPanelControl: (id, c) => onControl(id, c),
})
const portrait = innerHeight > innerWidth
const COLS = portrait ? 2 : Math.min(3, N), ROWS = Math.ceil(N / COLS)
const gx = CELL_W / 360 + 0.14, gy = (CELL_H + 28) / 360 + 0.12
slots.forEach((s, i) => {
  const c = i % COLS, r = Math.floor(i / COLS)
  stage.addPanel({ id: `g${i}`, title: `Board ${i + 1}`, content: s.content, position: [(c - (COLS - 1) / 2) * gx, ((ROWS - 1) / 2 - r) * gy, 0], look: { curvature }, controls: ['maximize'] })
})

const backdrop = createBackdrop(stage.scene, { reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
let lastT = performance.now()
const tick = (t: number) => { backdrop.update(Math.min(0.05, (t - lastT) / 1000)); lastT = t; stage.invalidate(); requestAnimationFrame(tick) }
requestAnimationFrame(tick)

// ── camera: whole wall; zoom to a panel and exactly back ─────────────────────────────────────────
let faced: { id: string; back: ReturnType<typeof stage.getCameraPose> } | null = null
const frameAll = () => { faced = null; const p = stage.framePose(undefined, { margin: 0.1 }); if (p) void stage.flyTo(p, 800) }
function facePanel(id: string) {
  if (faced?.id === id) { goBack(); return }
  const pose = stage.facingPose(id, { margin: 0.04 }); if (!pose) return
  faced = { id, back: faced?.back ?? stage.getCameraPose() }; void stage.flyTo(pose, 700)
}
function goBack() { if (!faced) return; const b = faced.back; faced = null; void stage.flyTo(b, 700) }
function onControl(id: string, control: string) { if (control === 'maximize') facePanel(id) }   // □ = zoom to the board, and again to go back
frameAll()
document.getElementById('view-wall')!.addEventListener('click', frameAll)
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (faced) goBack(); else frameAll() } })

const statusEl = document.getElementById('status')!
function setStatus(kind: 'live' | 'sample' | 'connecting' | 'offline', text: string) { statusEl.dataset.kind = kind; statusEl.textContent = text }

// ── live source: online-go.com ───────────────────────────────────────────────────────────────────
let mode: 'live' | 'sample' | 'connecting' = 'connecting'
const ogs = new OGS()

/** fold a fetched game record into the slot's board: play only the moves we have not seen, rebuild if the record disagrees */
function applyRecord(slot: Slot, rec: GameRecord) {
  const gd = rec.gamedata, moves = gd.moves ?? []
  let g = slot.view.game
  if (!g || moves.length < g.moveCount) g = slot.view.game = fromGameData(gd)
  else for (let k = g.moveCount; k < moves.length; k++) g.play({ x: moves[k][0], y: moves[k][1] }, g.toMove)
  slot.view.over = !!rec.ended || (!!gd.phase && gd.phase !== 'play')
  slot.view.status = slot.view.over ? `ended${rec.outcome ? ': ' + rec.outcome : ''}` : 'live'
  slot.content.redraw()
}
function stopPolling(slot: Slot) { if (slot.poll) { clearInterval(slot.poll); slot.poll = undefined } }
function assign(slot: Slot, lg: ListedGame) {
  stopPolling(slot)
  slot.id = lg.id
  slot.view.black = { name: lg.black.username, rank: lg.black.rank }; slot.view.white = { name: lg.white.username, rank: lg.white.rank }
  slot.view.game = null; slot.view.status = 'loading…'; slot.view.over = false; slot.content.redraw()
  const pull = () => { if (slot.id !== lg.id) return; fetchGame(lg.id).then((rec) => { if (slot.id === lg.id) { applyRecord(slot, rec); if (slot.view.over) stopPolling(slot) } }).catch(() => { /* try again next tick */ }) }
  pull(); slot.poll = window.setInterval(pull, 4000)
}
async function refreshLive() {
  const listed = await ogs.liveGames(24)
  const taken = new Set(slots.map((s) => s.id))
  const fresh = listed.filter((g) => !taken.has(g.id))
  for (const s of slots) {
    if (s.id !== null && !s.view.over) continue                                      // keep boards that are still being played
    const next = fresh.shift(); if (!next) break
    assign(s, next)
  }
  if (mode !== 'live') { mode = 'live'; setStatus('live', '● live from online-go.com') }
}

// ── sample source: seeded random games, so the wall still works offline (and in tests) ───────────
function startSample() {
  mode = 'sample'; ogs.close(); setStatus('sample', forceSample ? 'sample games (not live)' : 'online-go.com unreachable: sample games')
  const names = ['Hoshi', 'Tengen', 'Sente', 'Gote', 'Ko', 'Miai', 'Seki', 'Atari', 'Joseki', 'Fuseki', 'Aji', 'Moyo']
  slots.forEach((s, i) => {
    const size = [19, 13, 9][i % 3]
    let seed = 7 + i * 31
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const g = new GoGame(size, size); let c: 1 | 2 = 1
    for (let k = 0; k < 20 + Math.floor(rnd() * 40); k++) { g.play(randomMove(g, c, rnd), c); c = c === 1 ? 2 : 1 }
    s.id = 9000 + i
    s.view.game = g; s.view.status = 'sample'; s.view.over = false
    s.view.black = { name: names[(i * 2) % names.length], rank: 33 - i }; s.view.white = { name: names[(i * 2 + 1) % names.length], rank: 32 - i }
    s.content.redraw()
    s.sample = { rnd, timer: window.setInterval(() => {
      const gg = s.view.game!; gg.play(randomMove(gg, gg.toMove, rnd), gg.toMove); s.content.redraw()
    }, 1100 + i * 230) }
  })
}

if (forceSample) startSample()
else {
  ogs.onStatus = (st) => { if (st === 'closed' && mode === 'connecting') { /* retries on its own; the timeout below falls back */ } }
  ogs.onOpen = () => { void refreshLive().catch(() => { /* the fallback timer handles a dead feed */ }) }
  setStatus('connecting', 'connecting to online-go.com…')
  ogs.connect()
  setInterval(() => { if (mode === 'live') void refreshLive().catch(() => {}) }, 60_000)
  setTimeout(() => { if (mode === 'connecting') startSample() }, 9000)
}

;(window as unknown as Record<string, unknown>).__gowall = {
  stage, slots, backdrop, GoGame, fromGameData, facePanel, goBack, onControl, get faced() { return faced }, get mode() { return mode },
}
