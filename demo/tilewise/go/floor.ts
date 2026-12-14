/**
 * Live Go on the floor: flat 2D boards lying on the backdrop's pink grid, behind the vertical Tilewise wall. They drift toward the viewer with
 * the grid (so the moving background IS live games); a board that passes under the camera goes back to the far end, and a finished game
 * is swapped for a fresh live one as it wraps. Games come from online-go.com (live list over its websocket, each game polled from its
 * public JSON record), or — offline / ?go=sample — from seeded sample games.
 */
import * as THREE from 'three'
import { GoGame, fromGameData, randomMove } from './go'
import { OGS, fetchGame } from './ogs'
import type { GameRecord, ListedGame } from './ogs'
import { CELL_H, CELL_W, drawGoGame } from './board'
import type { GameView } from './board'

export type FloorStatus = 'connecting' | 'live' | 'sample'
export interface GoFloorOptions {
  floorY: number
  mode: 'live' | 'sample'
  onStatus?: (s: FloorStatus, text: string) => void
  maxAnisotropy?: number
  reduceMotion?: boolean
}
export interface GoFloor {
  /** move the boards `dz` world units toward the camera (the backdrop's floor scroll) */
  update(dz: number): void
  readonly status: FloorStatus
  readonly slots: readonly Slot[]
  dispose(): void
}
export interface Slot { id: number | null; view: GameView; mesh: THREE.Mesh; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; poll?: number; sample?: number }

const LANES = [-4.3, 0, 4.3], ROW_GAP = 8, ROWS = 3, LENGTH = ROW_GAP * ROWS
const BOARD_W = 2.7, BOARD_D = BOARD_W * CELL_H / CELL_W
const Z_WRAP = 4.8              // a board's centre past this has left the bottom of the screen
const SCALE = 2                 // texture pixels per logical px

export function createGoFloor(scene: THREE.Scene, o: GoFloorOptions): GoFloor {
  const group = new THREE.Group(); group.name = 'tilewise-go-floor'; scene.add(group)
  const geo = new THREE.PlaneGeometry(BOARD_W, BOARD_D); geo.rotateX(-Math.PI / 2)        // lies flat; the picture's top edge points away from the viewer
  const slots: Slot[] = []
  let status: FloorStatus = 'connecting'
  const setStatus = (s: FloorStatus, text: string) => { status = s; o.onStatus?.(s, text) }

  LANES.forEach((x, lane) => {
    for (let row = 0; row < ROWS; row++) {
      const canvas = document.createElement('canvas'); canvas.width = CELL_W * SCALE; canvas.height = CELL_H * SCALE
      const tex = new THREE.CanvasTexture(canvas); tex.anisotropy = o.maxAnisotropy ?? 4; tex.colorSpace = THREE.SRGBColorSpace
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xd2c6e8, transparent: true, opacity: 0.94, fog: true, toneMapped: false })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(x, o.floorY + 0.02, 1 - row * ROW_GAP - (lane === 1 ? ROW_GAP / 2 : 0))   // the middle lane is staggered half a row
      group.add(mesh)
      slots.push({ id: null, view: { game: null, status: 'connecting…', over: false }, mesh, tex, canvas })
    }
  })
  const paint = (s: Slot) => {
    const ctx = s.canvas.getContext('2d')!; ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0); ctx.clearRect(0, 0, CELL_W, CELL_H)
    drawGoGame(ctx, s.view); s.tex.needsUpdate = true
  }
  slots.forEach(paint)

  // ── live: online-go.com ────────────────────────────────────────────────────────────────────────
  const ogs = new OGS()
  let fresh: ListedGame[] = []
  const stopPolling = (s: Slot) => { if (s.poll) { clearInterval(s.poll); s.poll = undefined } }
  function applyRecord(s: Slot, rec: GameRecord) {
    const gd = rec.gamedata, moves = gd.moves ?? []
    let g = s.view.game
    if (!g || moves.length < g.moveCount) g = s.view.game = fromGameData(gd)
    else for (let k = g.moveCount; k < moves.length; k++) g.play({ x: moves[k][0], y: moves[k][1] }, g.toMove)
    s.view.over = !!rec.ended || (!!gd.phase && gd.phase !== 'play')
    s.view.status = s.view.over ? `ended${rec.outcome ? ': ' + rec.outcome : ''}` : 'live'
    paint(s)
  }
  function assign(s: Slot, lg: ListedGame) {
    stopPolling(s); s.id = lg.id
    s.view.black = { name: lg.black.username, rank: lg.black.rank }; s.view.white = { name: lg.white.username, rank: lg.white.rank }
    s.view.game = null; s.view.status = 'loading…'; s.view.over = false; paint(s)
    const pull = () => { if (s.id !== lg.id) return; fetchGame(lg.id).then((rec) => { if (s.id === lg.id) { applyRecord(s, rec); if (s.view.over) stopPolling(s) } }).catch(() => { /* next tick */ }) }
    pull(); s.poll = window.setInterval(pull, 4000)
  }
  /** hand out fresh live games to boards that are empty or finished */
  function fill() {
    for (const s of slots) { if (s.id !== null && !s.view.over) continue; const next = fresh.shift(); if (!next) break; assign(s, next) }
  }
  async function refresh() {
    const listed = await ogs.liveGames(30)
    const taken = new Set(slots.map((s) => s.id))
    fresh = listed.filter((g) => !taken.has(g.id))
    fill()
    if (status !== 'live') setStatus('live', '● live Go from online-go.com')
  }

  // ── sample: seeded random games ────────────────────────────────────────────────────────────────
  function startSample(why: string) {
    ogs.close(); setStatus('sample', why)
    const names = ['Hoshi', 'Tengen', 'Sente', 'Gote', 'Ko', 'Miai', 'Seki', 'Atari', 'Joseki', 'Fuseki', 'Aji', 'Moyo']
    slots.forEach((s, i) => {
      stopPolling(s)
      let seed = 11 + i * 37
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
      const size = [19, 13, 9][i % 3], g = new GoGame(size, size); let c: 1 | 2 = 1
      for (let k = 0; k < 20 + Math.floor(rnd() * 50); k++) { g.play(randomMove(g, c, rnd), c); c = c === 1 ? 2 : 1 }
      s.id = 9000 + i; s.view.game = g; s.view.status = 'sample'; s.view.over = false
      s.view.black = { name: names[(i * 2) % names.length], rank: 33 - (i % 6) }; s.view.white = { name: names[(i * 2 + 1) % names.length], rank: 32 - (i % 6) }
      paint(s)
      s.sample = window.setInterval(() => { const gg = s.view.game!; gg.play(randomMove(gg, gg.toMove, rnd), gg.toMove); paint(s) }, 1500 + (i % 5) * 300)
    })
  }

  let refreshTimer = 0, fallbackTimer = 0
  if (o.mode === 'sample') startSample('sample Go games (not live)')
  else {
    ogs.onOpen = () => { void refresh().catch(() => { /* the fallback timer handles a dead feed */ }) }
    setStatus('connecting', 'connecting to online-go.com…')
    ogs.connect()
    refreshTimer = window.setInterval(() => { if (status === 'live') void refresh().catch(() => {}) }, 60_000)
    fallbackTimer = window.setTimeout(() => { if (status === 'connecting') startSample('online-go.com unreachable: sample Go games') }, 9000)
  }

  return {
    update(dz) {
      for (const s of slots) {
        s.mesh.position.z += dz
        if (s.mesh.position.z > Z_WRAP) { s.mesh.position.z -= LENGTH; if (status === 'live' && s.view.over) fill() }   // back to the far end; a finished game gets replaced
      }
    },
    get status() { return status },
    get slots() { return slots },
    dispose() {
      ogs.close(); clearInterval(refreshTimer); clearTimeout(fallbackTimer)
      slots.forEach((s) => { stopPolling(s); if (s.sample) clearInterval(s.sample); s.tex.dispose(); (s.mesh.material as THREE.Material).dispose() })
      geo.dispose(); scene.remove(group)
    },
  }
}
