/** The Tilewise rules panel: what the goal is, what the colours mean, how points and hints work — and a START button that sends the camera to the game. */
import { CathodeSurface } from '../../src/CathodeSurface'
import { surfaceContent } from '../../src/panelContent'
import type { PanelContent } from '../../src/panelContent'
import { C, FONT, clearTo, drawTile, rrect } from './paint'

export const HELP_W = 344, HELP_H = 668
const P = 18
const START = { x: P, y: HELP_H - P - 40, w: HELP_W - 2 * P, h: 40 }

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let line = ''
  for (const w of text.split(' ')) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w } else line = t }
  if (line) out.push(line); return out
}

export function helpContent(onStart: () => void): PanelContent {
  let invalidate = () => {}, hover = false
  const surface = new CathodeSurface({
    mode: 'world',
    paint: (canvas, { dpr }) => {
      const k = clearTo(canvas, dpr); if (!k) return
      const { ctx } = k; let y = P
      const heading = (t: string) => { ctx.fillStyle = C.wood; ctx.font = `800 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, P, y + 12); y += 22 }
      const para = (t: string, color = C.text) => { ctx.fillStyle = color; ctx.font = `500 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; for (const l of wrap(ctx, t, HELP_W - 2 * P)) { ctx.fillText(l, P, y + 12); y += 18 } y += 8 }

      ctx.fillStyle = C.text; ctx.font = `800 24px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText('How to win', P, y + 22); y += 38
      heading('THE GOAL')
      para('A secret 5-letter word is hiding in your rack, and in today’s news: it is the blank in one of the headlines under IN THE NEWS. The rack holds its five letters plus a few extras that are NOT in it. Find the word in 6 plays.')
      heading('EACH PLAY')
      para('Tap tiles (or type) to spell any real 5-letter word from the rack, then press PLAY. Every tile of your word comes back coloured:')
      const row: [string, 'hit' | 'near' | 'miss', string][] = [['S', 'hit', 'right letter, right spot'], ['T', 'near', 'in the word, wrong spot'], ['Z', 'miss', 'not in the word']]
      for (const [ch, kind, text] of row) {
        drawTile(ctx, P, y, 30, 30, ch, 1, kind)
        ctx.fillStyle = C.text; ctx.font = `500 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, P + 42, y + 14); y += 36
      }
      y += 4
      para('Use the colours to work out the secret word, then play it. You win when all five tiles are green.')
      heading('POINTS')
      para('Every play scores its tile values, like Scrabble. Premium squares are scattered at random across the board, and your word scores on the row you play it: DL doubles a letter, TL triples it, DW doubles the word. Win early for +30 per unused play.')
      heading('STUCK?')
      para('You start with a free hint: the clue under the board. Still stuck? Press HINT to reveal a letter in its spot (-20 points each, up to two).', C.good)

      const b = START
      ctx.fillStyle = hover ? '#f2dfb4' : C.wood; rrect(ctx, b.x, b.y, b.w, b.h, 8); ctx.fill()
      ctx.fillStyle = C.ink; ctx.font = `800 14px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('START PLAYING', b.x + b.w / 2, b.y + b.h / 2 + 1)
    },
  })
  const inBtn = (x: number, y: number) => x >= START.x && x <= START.x + START.w && y >= START.y && y <= START.y + START.h
  const content = surfaceContent(surface, HELP_W, HELP_H, {
    attach: (fn) => { invalidate = fn },
    dispose: () => { invalidate = () => {}; surface.dispose() },
  })
  content.pointer = (e) => {
    if (e.kind === 'leave') { if (hover) { hover = false; invalidate() } return null }
    if (e.x < 0) return null
    const over = inBtn(e.x, e.y)
    if (e.kind === 'move') { if (over !== hover) { hover = over; invalidate() } return over ? 'pointer' : null }
    if (e.kind === 'click' && over) { onStart(); return 'pointer' }
    return null
  }
  return content
}
