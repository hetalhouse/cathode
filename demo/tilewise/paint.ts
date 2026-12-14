/** Shared canvas drawing for Tilewise panels: the palette, the wooden tile, the rounded rect. */
export const C = {
  bg: '#0b1a15', empty: '#10261f', text: '#f3ecdc', dim: '#8fa89b', good: '#b8f0c8', bad: '#ffb4a8',
  wood: '#e9d3a3', woodEdge: '#b8975a', ink: '#2b2118',
  hit: '#3f9a5f', hitEdge: '#2c7646', near: '#d8a23a', nearEdge: '#a97a22', miss: '#3a4a44', missEdge: '#2a3833',
  DL: '#1d4a5e', TL: '#1f4f7f', DW: '#6b2c3b',
}
export const FONT = `'Bricolage Grotesque', system-ui, sans-serif`

export type TileKind = 'wood' | 'hit' | 'near' | 'miss'
const FILL: Record<TileKind, [string, string, string]> = {
  wood: [C.wood, C.woodEdge, C.ink], hit: [C.hit, C.hitEdge, '#fff'], near: [C.near, C.nearEdge, '#2a1d05'], miss: [C.miss, C.missEdge, '#c9d4cd'],
}

export function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r)
}

/** a Scrabble-style tile: face colour, a darker bottom edge, the letter and its point value; scaleY squashes it about its centre (the flip) */
export function drawTile(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ch: string, val: number, kind: TileKind, opts: { alpha?: number; scaleY?: number; glow?: boolean } = {}) {
  const [face, edge, ink] = FILL[kind]
  ctx.save()
  ctx.globalAlpha = opts.alpha ?? 1
  const sy = opts.scaleY ?? 1
  ctx.translate(x + w / 2, y + h / 2); ctx.scale(1, Math.max(0.001, sy)); ctx.translate(-(x + w / 2), -(y + h / 2))
  if (opts.glow) { ctx.shadowColor = face; ctx.shadowBlur = 10 }
  ctx.fillStyle = edge; rrect(ctx, x, y + 3, w, h - 3, 6); ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = face; rrect(ctx, x, y, w, h - 4, 6); ctx.fill()
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.font = `800 ${Math.round(h * 0.5)}px ${FONT}`
  ctx.fillText(ch.toUpperCase(), x + w / 2, y + (h - 4) / 2 + 1)
  ctx.font = `700 ${Math.max(8, Math.round(h * 0.2))}px ${FONT}`; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'
  ctx.fillText(String(val), x + w - 5, y + h - 9)
  ctx.restore()
}

export function clearTo(canvas: HTMLCanvasElement, dpr: number): { ctx: CanvasRenderingContext2D; W: number; H: number } | null {
  const ctx = canvas.getContext('2d'); if (!ctx) return null
  const W = canvas.width / dpr, H = canvas.height / dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H)
  return { ctx, W, H }
}
