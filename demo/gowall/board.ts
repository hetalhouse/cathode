/** One Go game as a cathode panel: a wooden board with stones, the last move ringed, and a footer with both players. */
import { CathodeSurface } from '../../src/CathodeSurface'
import { surfaceContent } from '../../src/panelContent'
import type { PanelContent } from '../../src/panelContent'
import { rankLabel } from './go'
import type { GoGame } from './go'

export const BOARD_PX = 300, FOOT_PX = 40
export const CELL_W = BOARD_PX, CELL_H = BOARD_PX + FOOT_PX
const FONT = `'Bricolage Grotesque', system-ui, sans-serif`

export interface PlayerView { name: string; rank?: number }
export interface GameView {
  game: GoGame | null
  black?: PlayerView; white?: PlayerView
  /** short status shown top-right of the footer: 'live', 'sample', 'ended: Resignation' … */
  status: string
  over: boolean
}

const STARS: Record<number, number[]> = { 19: [3, 9, 15], 13: [3, 6, 9], 9: [2, 4, 6] }

export function goBoardContent(getView: () => GameView): PanelContent & { redraw(): void } {
  let invalidate = () => {}
  const surface = new CathodeSurface({
    mode: 'world',
    paint: (canvas, { dpr }) => {
      const ctx = canvas.getContext('2d'); if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const v = getView(), g = v.game
      // wood
      const wood = ctx.createLinearGradient(0, 0, BOARD_PX, BOARD_PX); wood.addColorStop(0, '#e0b066'); wood.addColorStop(1, '#c98f45')
      ctx.fillStyle = wood; ctx.fillRect(0, 0, BOARD_PX, BOARD_PX)
      ctx.fillStyle = '#0e0818'; ctx.fillRect(0, BOARD_PX, CELL_W, FOOT_PX)

      if (!g) {
        ctx.fillStyle = '#5a3a14'; ctx.font = `600 14px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText('finding a live game…', BOARD_PX / 2, BOARD_PX / 2); drawFoot(ctx, v, null); return
      }
      const n = g.w, m = n >= 19 ? 16 : n >= 13 ? 22 : 30, step = (BOARD_PX - 2 * m) / (n - 1)
      const px = (i: number) => m + i * step
      ctx.strokeStyle = '#4a3216'; ctx.lineWidth = 1; ctx.beginPath()
      for (let i = 0; i < n; i++) { ctx.moveTo(px(i), m); ctx.lineTo(px(i), px(n - 1)); ctx.moveTo(m, px(i)); ctx.lineTo(px(n - 1), px(i)) }
      ctx.stroke(); ctx.lineWidth = 1.8; ctx.strokeRect(m, m, step * (n - 1), step * (n - 1))
      ctx.fillStyle = '#4a3216'
      for (const a of STARS[n] ?? []) for (const b of STARS[n] ?? []) { ctx.beginPath(); ctx.arc(px(a), px(b), Math.max(1.8, step * 0.1), 0, 7); ctx.fill() }
      const r = step * 0.47
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const s = g.at(x, y); if (!s) continue
        const cx = px(x), cy = px(y)
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1.5
        const gr = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r)
        if (s === 1) { gr.addColorStop(0, '#5d5d5d'); gr.addColorStop(1, '#050505') } else { gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#c9c9c9') }
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.restore()
      }
      if (g.last) { ctx.strokeStyle = '#ff2fae'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(px(g.last.x), px(g.last.y), r * 0.55, 0, 7); ctx.stroke() }
      drawFoot(ctx, v, g)
    },
  })

  const content = surfaceContent(surface, CELL_W, CELL_H, {
    attach: (fn) => { invalidate = fn },
    dispose: () => { invalidate = () => {}; surface.dispose() },
  }) as PanelContent & { redraw(): void }
  content.redraw = () => invalidate()
  return content
}

function drawFoot(ctx: CanvasRenderingContext2D, v: GameView, g: GoGame | null) {
  const y0 = BOARD_PX, row = (i: number) => y0 + 14 + i * 16
  const line = (i: number, color: '#000' | '#fff', p: PlayerView | undefined, caps: number, turn: boolean) => {
    const y = row(i)
    ctx.fillStyle = color; ctx.strokeStyle = '#8a7aa8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(14, y, 5, 0, 7); ctx.fill(); ctx.stroke()
    if (turn) { ctx.strokeStyle = '#ff2fae'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(14, y, 8, 0, 7); ctx.stroke() }
    ctx.fillStyle = '#f2e9ff'; ctx.font = `600 12px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    const name = p ? `${p.name.length > 15 ? p.name.slice(0, 14) + '…' : p.name}  ${rankLabel(p.rank)}` : '—'
    ctx.fillText(name, 28, y + 0.5)
    if (g && caps) { ctx.fillStyle = '#b6a3d6'; ctx.font = `500 11px ${FONT}`; ctx.fillText(`+${caps}`, 168, y + 0.5) }
  }
  line(0, '#000', v.black, g?.captures.black ?? 0, !!g && !v.over && g.toMove === 1)
  line(1, '#fff', v.white, g?.captures.white ?? 0, !!g && !v.over && g.toMove === 2)
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f2e9ff'; ctx.font = `700 12px ${FONT}`; ctx.fillText(g ? `move ${g.moveCount}` : '', CELL_W - 12, row(0) + 0.5)
  ctx.fillStyle = v.over ? '#ffb86b' : '#7dffc4'; ctx.font = `600 11px ${FONT}`; ctx.fillText(v.status, CELL_W - 12, row(1) + 0.5)
}
