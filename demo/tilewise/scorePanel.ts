/** The score strip: always above the board, so the score, the round and what this round asks of you are in view while you play. */
import { CathodeSurface } from '../../src/CathodeSurface'
import { surfaceContent } from '../../src/panelContent'
import type { PanelContent } from '../../src/panelContent'
import { C, FONT, clearTo } from './paint'

export const SCORE_W = 344, SCORE_H = 86
const P = 16

export interface ScoreView {
  score: number; total: number; round: number; play: number; maxPlays: number
  hints: number; maxHints: number; hintCost: number; rackSize: number
  over: boolean; won: boolean
}

export function scoreContent(view: () => ScoreView): PanelContent & { redraw(): void } {
  let invalidate = () => {}
  const surface = new CathodeSurface({
    mode: 'world',
    paint: (canvas, { dpr }) => {
      const k = clearTo(canvas, dpr); if (!k) return
      const { ctx } = k, v = view()
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
      ctx.fillStyle = C.dim; ctx.font = `700 11px ${FONT}`; ctx.fillText('SCORE', P, 24)
      ctx.fillStyle = v.score < 0 ? C.bad : v.won ? C.good : '#ffd0f4'; ctx.font = `800 40px ${FONT}`; ctx.fillText(String(v.score), P, 64)
      const x = 150
      ctx.fillStyle = C.text; ctx.font = `700 13px ${FONT}`
      ctx.fillText(`ROUND ${v.round}`, x, 24); ctx.fillStyle = C.dim; ctx.font = `500 13px ${FONT}`
      ctx.fillText(`Total ${v.total}`, x + 86, 24)
      ctx.fillStyle = C.text; ctx.font = `600 12px ${FONT}`
      ctx.fillText(`Play ${Math.min(v.play, v.maxPlays)} of ${v.maxPlays}`, x, 46)
      ctx.fillStyle = v.maxHints === 0 ? C.bad : C.text
      ctx.fillText(v.maxHints === 0 ? 'No hints' : `Hints ${v.hints}/${v.maxHints}  (−${v.hintCost} each)`, x, 66)
      ctx.fillStyle = C.dim; ctx.font = `500 11px ${FONT}`; ctx.textAlign = 'right'
      ctx.fillText(`${v.rackSize} tiles`, SCORE_W - P, 46)
    },
  })
  const content = surfaceContent(surface, SCORE_W, SCORE_H, {
    attach: (fn) => { invalidate = fn },
    dispose: () => { invalidate = () => {}; surface.dispose() },
  }) as PanelContent & { redraw(): void }
  content.redraw = () => invalidate()
  return content
}
