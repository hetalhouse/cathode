/**
 * Go rules, just enough to DRAW a game: place a stone, remove captured groups, count captures. No ko/legality checks —
 * every move we replay already came from a server (or from our own sample generator, which only picks legal points).
 */
export type Stone = 0 | 1 | 2                   // empty | black | white
export interface Move { x: number; y: number }  // x < 0 = pass

export class GoGame {
  readonly w: number; readonly h: number
  board: Uint8Array
  captures = { black: 0, white: 0 }             // stones each colour has captured
  moveCount = 0
  last: Move | null = null
  toMove: 1 | 2 = 1
  constructor(w: number, h: number) { this.w = w; this.h = h; this.board = new Uint8Array(w * h) }

  at(x: number, y: number): Stone { return this.board[y * this.w + x] as Stone }
  private nbrs(x: number, y: number): [number, number][] {
    const out: [number, number][] = []
    if (x > 0) out.push([x - 1, y]); if (x < this.w - 1) out.push([x + 1, y]); if (y > 0) out.push([x, y - 1]); if (y < this.h - 1) out.push([x, y + 1])
    return out
  }
  /** the connected same-colour group at (x,y) and whether it has any liberty */
  private group(x: number, y: number): { stones: number[]; alive: boolean } {
    const c = this.at(x, y), seen = new Set<number>([y * this.w + x]), stack: [number, number][] = [[x, y]]; let alive = false
    while (stack.length) {
      const [cx, cy] = stack.pop()!
      for (const [nx, ny] of this.nbrs(cx, cy)) {
        const v = this.at(nx, ny), k = ny * this.w + nx
        if (v === 0) alive = true
        else if (v === c && !seen.has(k)) { seen.add(k); stack.push([nx, ny]) }
      }
    }
    return { stones: [...seen], alive }
  }

  /** put a stone down without counting it as a move (handicap / setup stones) */
  setup(x: number, y: number, c: 1 | 2) { if (x >= 0 && x < this.w && y >= 0 && y < this.h) this.board[y * this.w + x] = c }

  /** play a move for `c`: captures first, then (should never happen) a suicide is removed too */
  play(m: Move, c: 1 | 2) {
    this.moveCount++; this.last = m.x < 0 ? null : m; this.toMove = c === 1 ? 2 : 1
    if (m.x < 0 || m.x >= this.w || m.y >= this.h) return
    this.board[m.y * this.w + m.x] = c
    const foe = c === 1 ? 2 : 1
    for (const [nx, ny] of this.nbrs(m.x, m.y)) {
      if (this.at(nx, ny) !== foe) continue
      const g = this.group(nx, ny)
      if (!g.alive) for (const k of g.stones) { this.board[k] = 0; if (c === 1) this.captures.black++; else this.captures.white++ }
    }
    const own = this.group(m.x, m.y)
    if (!own.alive) for (const k of own.stones) this.board[k] = 0
  }
}

/** OGS sends setup stones as a string of letter pairs: "aabbcc" = (0,0) (1,1) (2,2) */
export function parsePairs(s: string): Move[] {
  const out: Move[] = []
  for (let i = 0; i + 1 < (s || '').length; i += 2) out.push({ x: s.charCodeAt(i) - 97, y: s.charCodeAt(i + 1) - 97 })
  return out
}

export interface GameData {
  width: number; height: number
  initial_player?: 'black' | 'white'
  initial_state?: { black?: string; white?: string }
  moves?: number[][]
  phase?: string; outcome?: string
}

/** rebuild a game from a full OGS gamedata record */
export function fromGameData(d: GameData): GoGame {
  const g = new GoGame(d.width, d.height)
  for (const m of parsePairs(d.initial_state?.black ?? '')) g.setup(m.x, m.y, 1)
  for (const m of parsePairs(d.initial_state?.white ?? '')) g.setup(m.x, m.y, 2)
  let c: 1 | 2 = d.initial_player === 'white' ? 2 : 1
  g.toMove = c
  for (const mv of d.moves ?? []) { g.play({ x: mv[0], y: mv[1] }, c); c = c === 1 ? 2 : 1 }
  return g
}

/** OGS rank number -> "12k" / "3d" */
export function rankLabel(rank: number | undefined): string {
  if (rank === undefined || !isFinite(rank)) return '?'
  const r = Math.floor(rank)
  return r < 30 ? `${Math.max(1, 30 - r)}k` : `${Math.min(9, r - 29)}d`
}

/** Seeded random PLAYABLE point (empty, and the stone will have a liberty after captures) — for the offline sample games */
export function randomMove(g: GoGame, c: 1 | 2, rnd: () => number): Move {
  for (let tries = 0; tries < 80; tries++) {
    const x = Math.floor(rnd() * g.w), y = Math.floor(rnd() * g.h)
    if (g.at(x, y) !== 0) continue
    const t = new GoGame(g.w, g.h); t.board = g.board.slice(); t.play({ x, y }, c)
    if (t.at(x, y) === c) return { x, y }
  }
  return { x: -1, y: -1 }
}
