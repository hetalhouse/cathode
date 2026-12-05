/**
 * CanvasGrid.ts — canvas2d grid renderer for cathode
 *
 * Draws the full grid (header + rows + pinned) to an HTMLCanvasElement.
 * The canvas is used as a THREE.CanvasTexture fed to the barrel-distortion shader.
 */

import type { CSSProperties } from 'vue'
import type { ResolvedCol } from './types'

// ── Theme palettes ─────────────────────────────────────────────────────────────

export interface GridColors {
  bg:         string
  headerBg:   string
  text:       string
  textHeader: string
  border:     string
  accent:     string   // selection highlight / active filter
  rowAlt:     string   // alternating row tint (subtle)
}

export const THEME_COLORS: Record<string, GridColors> = {
  none: {
    // bg fully transparent so the parent (glass CathodeContainer) shows
    // through. Header keeps modest opacity for contrast against rows.
    bg: 'rgba(0,0,0,0)', headerBg: 'rgba(18,18,42,0.65)',
    text: '#e8f2ff', textHeader: '#6a90b8', border: '#2a3a50',
    accent: '#40a0f0', rowAlt: 'rgba(255,255,255,0.018)',
  },
  phosphor: {
    bg: '#060d06', headerBg: '#030703',
    text: '#33ff33', textHeader: '#00cc00', border: '#0a250a',
    accent: '#80ff80', rowAlt: 'rgba(51,255,51,0.025)',
  },
  amber: {
    bg: '#0a0700', headerBg: '#060400',
    text: '#ffb000', textHeader: '#ffd000', border: '#2a1500',
    accent: '#ffd060', rowAlt: 'rgba(255,176,0,0.025)',
  },
  paper: {
    // bg fully transparent so the parent (glass CathodeContainer) shows
    // through in day mode — same propagation pattern as 'none' (1c79043).
    // Header keeps a subtle white tint for contrast against rows.
    // Border bumped from #dee2e6 (very light grey, nearly invisible on
    // the brighter screen surface after the 2026-05-01 vignette/bg
    // changes) to #bfc8d4 — gridlines now read as proper rules.
    bg: 'rgba(0,0,0,0)', headerBg: 'rgba(255,255,255,0.65)',
    text: '#222222', textHeader: '#158cba', border: '#bfc8d4',
    accent: '#158cba', rowAlt: 'rgba(21,140,186,0.04)',
  },
}

export const HEADER_H  = 30
export const FONT_SIZE  = 12
const HDR_FONT_SIZE    = 10

// ── Variable row-height (word-wrap) support ────────────────────────────────────
// Per-line height and vertical padding for wrapped cells. Chosen so a
// single-line wrapped cell equals a ~24px base row (14 + 2*5), and each extra
// wrapped line adds LINE_H. Shared by the renderer (drawing) and CathodeGrid
// (row-height measurement) so line counts and drawing stay in lockstep.
export const LINE_H    = 14
export const WRAP_VPAD = 5

/** Grid data-cell font string — the SINGLE source of truth for measurement + draw. */
export function gridCellFont(): string {
  return `${FONT_SIZE}px system-ui, -apple-system, sans-serif`
}

/**
 * Word-wrap `text` to fit `maxWidth` px at the ctx's CURRENT font. Caller must
 * set `ctx.font = gridCellFont()` first. A single word wider than maxWidth is
 * left on its own (over-long) line rather than force-broken — the cell clip
 * handles the overflow.
 */
export function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const s = String(text ?? '')
  if (!s) return ['']
  const words = s.split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const trial = cur ? cur + ' ' + w : w
    if (!cur || ctx.measureText(trial).width <= maxWidth) {
      cur = trial
    } else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

/** Height (px) of a row whose tallest wrapped cell has `lineCount` lines. */
export function rowHeightFor(lineCount: number, baseRowHeight: number): number {
  return Math.max(baseRowHeight, lineCount * LINE_H + WRAP_VPAD * 2)
}

/**
 * Prefix-sum of row tops. `offsets[i]` = y of row i's top; `offsets[rowCount]` =
 * total content height. Only built when a grid actually has variable heights.
 */
export function buildRowOffsets(rowHeights: number[], rowCount: number): number[] {
  const offs = new Array(rowCount + 1)
  offs[0] = 0
  for (let i = 0; i < rowCount; i++) offs[i + 1] = offs[i] + (rowHeights[i] ?? 0)
  return offs
}

/** Largest row index `i` with `offsets[i] <= y` (the row containing y). Clamped ≥ 0. */
export function rowAtOffset(offsets: number[], y: number): number {
  if (y <= 0) return 0
  let lo = 0
  let hi = offsets.length - 1   // = rowCount
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (offsets[mid] <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

// ── Draw options ───────────────────────────────────────────────────────────────

export interface DrawGridOpts {
  /** draw a ⋮ column-menu icon at the far right of every header (the host opens its menu on a click there) */
  columnMenu?:  boolean
  cols:         ResolvedCol[]
  rows:         any[]
  pinnedRows:   any[]
  rowHeight:    number
  /**
   * Device-pixel ratio. When > 1, the canvas backing store is `logicalSize × dpr`;
   * the grid then draws in LOGICAL coordinates but renders at physical resolution
   * (crisp gridlines, borders, and text on retina). Default 1.
   */
  dpr?:         number
  /**
   * Optional per-row heights (parallel to `rows`) for variable-height rows —
   * supplied only when a column has `wrap: true`. When omitted, every data row
   * is `rowHeight` tall (the original uniform behaviour, byte-identical). Pinned
   * and aggregate rows always use the uniform `rowHeight`.
   */
  rowHeights?:  number[]
  scrollY:      number        // vertical scroll offset (px)
  scrollX:      number        // horizontal scroll offset (px)
  theme:        string
  glow:         boolean
  /** Ordered sort criteria (primary first) */
  sorts:        { colId: string, dir: 'asc' | 'desc' }[]
  colFilters:   Record<string, string>
  hoveredRow:   number        // index in rows, -1 = none
  selectedRow:  number        // index in rows, -1 = none — the "active" cell (cursor)
  selectedCol:  number        // index in cols, -1 = none
  /**
   * Anchor of the selection range. The selection rectangle spans from
   * (selectionAnchorRow, selectionAnchorCol) to (selectedRow, selectedCol).
   * When the anchor equals the active cell (or is -1), selection is a
   * single cell. Excel-style: shift-arrow / shift-click moves only the
   * active cell, leaving the anchor in place.
   */
  selectionAnchorRow?: number
  selectionAnchorCol?: number
  formatCell:   (col: ResolvedCol, row: any) => string
  getCellStyle: (col: ResolvedCol, row: any) => CSSProperties

  /**
   * Optional aggregate row drawn sticky to the bottom — one cell per column
   * with the value already computed (sum/avg/etc) by the consumer. Pass
   * `null` (or omit) to skip the aggregate row entirely.
   */
  aggregateRow?: Record<string, string> | null
}

/** Height (px) of the aggregate row when present. */
export const AGG_ROW_H = 28

// ── Aggregator helpers ─────────────────────────────────────────────────────────

export type AggFunc = 'sum' | 'avg' | 'min' | 'max' | 'count' | ((v: any[]) => any)

/**
 * Apply an aggregator to a column's values across the supplied rows. Skips
 * null / undefined / non-numeric values for sum/avg/min/max; count only
 * counts rows where the value is defined.
 */
export function aggregate(
  values: any[],
  fn: AggFunc,
): any {
  if (typeof fn === 'function') return fn(values)

  // Filter out null/undefined for everything; sum/avg/min/max also need numeric.
  const defined = values.filter(v => v !== null && v !== undefined && v !== '')
  if (fn === 'count') return defined.length
  const nums = defined.map(v => Number(v)).filter(v => !Number.isNaN(v))
  if (nums.length === 0) return null

  switch (fn) {
    case 'sum': return nums.reduce((a, b) => a + b, 0)
    case 'avg': return nums.reduce((a, b) => a + b, 0) / nums.length
    case 'min': return Math.min(...nums)
    case 'max': return Math.max(...nums)
  }
}

// ── Main draw ──────────────────────────────────────────────────────────────────

export function drawGrid(canvas: HTMLCanvasElement, opts: DrawGridOpts): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // Retina: backing store is logical × dpr; draw in LOGICAL coords at physical resolution so 1px
  // gridlines/borders and text stay crisp. All the layout math below is unchanged (logical units).
  const dpr = opts.dpr && opts.dpr > 0 ? opts.dpr : 1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const W = canvas.width / dpr
  const H = canvas.height / dpr
  const c = THEME_COLORS[opts.theme] ?? THEME_COLORS['none']
  const { cols, rows, pinnedRows, rowHeight, scrollY, scrollX, glow } = opts

  // ── Background ──────────────────────────────────────────────────────────────
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, W, H)

  // Clip to canvas so partially-visible edge columns don't overflow
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, W, H)
  ctx.clip()

  const pinnedH  = pinnedRows.length * rowHeight
  const aggH     = opts.aggregateRow ? AGG_ROW_H : 0
  const bodyH    = H - HEADER_H - pinnedH - aggH

  // ── Header ───────────────────────────────────────────────────────────────────
  ctx.fillStyle = c.headerBg
  ctx.fillRect(0, 0, W, HEADER_H)

  ctx.textBaseline = 'middle'
  ctx.textAlign    = 'left'

  // hx tracks the CANVAS x position of each column (content_x - scrollX)
  let hx = -scrollX
  for (let ci = 0; ci < cols.length; ci++) {
    const col       = cols[ci]

    // Skip columns entirely off-screen
    if (hx + col.width <= 0) { hx += col.width; continue }
    if (hx >= W) break

    const hasFilter = !!opts.colFilters[col.colId]
    const sortIdx   = opts.sorts.findIndex(k => k.colId === col.colId)
    const isSort    = sortIdx >= 0
    const label     = (col.colDef.headerName ?? col.colId).toUpperCase()

    ctx.save()
    ctx.beginPath()
    ctx.rect(hx, 0, col.width, HEADER_H)
    ctx.clip()

    ctx.font      = `bold ${HDR_FONT_SIZE}px system-ui, -apple-system, sans-serif`
    ctx.fillStyle = hasFilter ? c.accent : c.textHeader
    if (glow) {
      // Two-pass header glow — wide halation under tighter halo so the
      // headers read as luminous through the barrel + scanline pipeline.
      ctx.shadowColor = c.textHeader
      ctx.shadowBlur  = 10
      ctx.fillText(label, hx + 8, HEADER_H / 2)
      ctx.shadowBlur  = 4
      ctx.fillText(label, hx + 8, HEADER_H / 2)
      ctx.shadowBlur  = 0
    } else {
      ctx.fillText(label, hx + 8, HEADER_H / 2)
    }

    // Sort arrow
    if (isSort) {
      const tw = ctx.measureText(label).width
      ctx.font      = `8px system-ui, -apple-system, sans-serif`
      ctx.fillStyle = c.accent
      const arrow = opts.sorts[sortIdx].dir === 'asc' ? '▲' : '▼'
      // Multi-sort: show precedence next to the arrow
      ctx.fillText(opts.sorts.length > 1 ? `${arrow}${sortIdx + 1}` : arrow, hx + 8 + tw + 4, HEADER_H / 2)
    }

    // Filter icon (moves left to make room for the column-menu icon when there is one)
    if (col.colDef.filter) {
      ctx.font        = `13px system-ui, -apple-system, sans-serif`
      ctx.fillStyle   = hasFilter ? c.accent : c.textHeader
      ctx.globalAlpha = hasFilter ? 1.0 : 0.38
      ctx.fillText('⌕', hx + col.width - 20 - (opts.columnMenu ? MENU_ICON_W : 0), HEADER_H / 2)
      ctx.globalAlpha = 1.0
    }

    // Column-menu icon: three stacked dots, strokes not glyphs (a glyph can fall back to a font without it)
    if (opts.columnMenu && col.width > MENU_ICON_W * 2) {
      ctx.fillStyle   = c.textHeader
      ctx.globalAlpha = 0.55
      const ix = hx + col.width - 13
      for (const dy of [-4.5, 0, 4.5]) { ctx.beginPath(); ctx.arc(ix, HEADER_H / 2 + dy, 1.5, 0, Math.PI * 2); ctx.fill() }
      ctx.globalAlpha = 1.0
    }

    ctx.restore()

    ctx.strokeStyle = c.border
    ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
    ctx.beginPath()
    ctx.moveTo(hx + col.width - 0.5, 0)
    ctx.lineTo(hx + col.width - 0.5, HEADER_H)
    ctx.stroke()

    hx += col.width
  }

  // Header bottom border
  ctx.strokeStyle = c.border
  ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
  ctx.beginPath()
  ctx.moveTo(0, HEADER_H - 0.5)
  ctx.lineTo(W, HEADER_H - 0.5)
  ctx.stroke()

  // ── Data rows ─────────────────────────────────────────────────────────────────
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, HEADER_H, W, bodyH)
  ctx.clip()

  // Per-row geometry. `rowHeights` is present only for wrap-enabled grids; when
  // absent every helper reduces to the original uniform `rowHeight` math, so
  // uniform grids render byte-identically and pay no offset-table cost.
  const rhArr   = opts.rowHeights && opts.rowHeights.length === rows.length ? opts.rowHeights : null
  const offsets = rhArr ? buildRowOffsets(rhArr, rows.length) : null
  const rowTop  = (i: number) => offsets ? offsets[i]   : i * rowHeight
  const rowHOf  = (i: number) => rhArr   ? rhArr[i]      : rowHeight

  const startRow = offsets ? rowAtOffset(offsets, scrollY) : Math.max(0, Math.floor(scrollY / rowHeight))
  let endRow: number
  if (offsets) {
    endRow = startRow
    while (endRow < rows.length && rowTop(endRow) < scrollY + bodyH) endRow++
  } else {
    endRow = Math.min(rows.length, Math.ceil((scrollY + bodyH) / rowHeight))
  }

  // Selection rectangle bounds — computed from the active cell + anchor.
  // When the anchor is missing (-1) the range collapses to the active cell.
  const aR = opts.selectionAnchorRow ?? opts.selectedRow
  const aC = opts.selectionAnchorCol ?? opts.selectedCol
  const selMinR = (opts.selectedRow >= 0 && aR >= 0) ? Math.min(opts.selectedRow, aR) : -1
  const selMaxR = (opts.selectedRow >= 0 && aR >= 0) ? Math.max(opts.selectedRow, aR) : -1
  const selMinC = (opts.selectedCol >= 0 && aC >= 0) ? Math.min(opts.selectedCol, aC) : -1
  const selMaxC = (opts.selectedCol >= 0 && aC >= 0) ? Math.max(opts.selectedCol, aC) : -1
  const isMultiCell = selMaxR > selMinR || selMaxC > selMinC

  // Track outer-rect pixel bounds while drawing cells, so we can stroke a
  // single border around the entire selection after all cells are rendered.
  let outerLeft = Number.POSITIVE_INFINITY
  let outerRight = Number.NEGATIVE_INFINITY
  let outerTop = Number.POSITIVE_INFINITY
  let outerBottom = Number.NEGATIVE_INFINITY

  // Three-pass cell-text glow (matching CanvasLog) or a plain fill. `ctx.fillStyle`
  // must already be the desired colour; `color` only drives the glow halo.
  const paintText = (txt: string, px: number, py: number, color: string) => {
    if (glow) {
      ctx.shadowColor = color
      ctx.shadowBlur  = 12; ctx.fillText(txt, px, py)
      ctx.shadowBlur  = 6;  ctx.fillText(txt, px, py)
      ctx.shadowBlur  = 2;  ctx.fillText(txt, px, py)
      ctx.shadowBlur  = 0
    } else {
      ctx.fillText(txt, px, py)
    }
  }

  for (let ri = startRow; ri < endRow; ri++) {
    const row = rows[ri]
    const rH  = rowHOf(ri)
    const ry  = HEADER_H + rowTop(ri) - scrollY

    // Alternating row tint
    if (ri % 2 === 1) {
      ctx.fillStyle = c.rowAlt
      ctx.fillRect(0, ry, W, rH)
    }

    // Hover
    const inSelRowRange = ri >= selMinR && ri <= selMaxR
    if (ri === opts.hoveredRow && !inSelRowRange) {
      ctx.fillStyle = 'rgba(255,255,255,0.045)'
      ctx.fillRect(0, ry, W, rH)
    }

    // Single-cell selection still tints the full row (Excel does this too,
    // via the row-header highlight). Multi-cell selection tints per-cell
    // below so cells outside the column range stay un-tinted.
    if (inSelRowRange && !isMultiCell) {
      ctx.fillStyle = hexToRgba(c.accent, 0.10)
      ctx.fillRect(0, ry, W, rH)
    }

    // Row bottom border
    ctx.strokeStyle = c.border
    ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
    ctx.beginPath()
    ctx.moveTo(0, ry + rH - 0.5)
    ctx.lineTo(W, ry + rH - 0.5)
    ctx.stroke()

    // Cells
    let cx = -scrollX
    for (let ci = 0; ci < cols.length; ci++) {
      const col = cols[ci]

      if (cx + col.width <= 0) { cx += col.width; continue }
      if (cx >= W) break

      // Per-cell selection tint (multi-cell only — single-cell uses the
      // full-row tint above so non-selected columns still get a faint hint).
      const inSelCellRect = inSelRowRange && ci >= selMinC && ci <= selMaxC
      if (inSelCellRect && isMultiCell) {
        ctx.fillStyle = hexToRgba(c.accent, 0.14)
        ctx.fillRect(cx, ry, col.width, rH)
      }

      // Track outer rect pixels for the post-loop border stroke
      if (inSelCellRect) {
        if (cx < outerLeft)             outerLeft = cx
        if (cx + col.width > outerRight) outerRight = cx + col.width
        if (ry < outerTop)               outerTop = ry
        if (ry + rH > outerBottom)       outerBottom = ry + rH
      }

      const rawStyle  = opts.getCellStyle(col, row)
      const textColor = (rawStyle.color as string) ?? c.text
      const align     = (rawStyle.textAlign as string) ?? 'left'
      const text      = opts.formatCell(col, row)

      ctx.save()
      ctx.beginPath()
      ctx.rect(cx + 1, ry, col.width - 2, rH)
      ctx.clip()

      ctx.font         = gridCellFont()
      ctx.fillStyle    = textColor
      ctx.textBaseline = 'middle'

      if (col.colDef.wrap) {
        // Wrapped, top-aligned multi-line — the row was sized to fit these lines.
        ctx.textAlign = 'left'
        const lines = wrapTextLines(ctx, text, Math.max(20, col.width - 16))
        let ly = ry + WRAP_VPAD + LINE_H / 2
        for (const ln of lines) {
          if (ly - LINE_H / 2 >= ry + rH) break
          paintText(ln, cx + 8, ly, textColor)
          ly += LINE_H
        }
      } else {
        // Single line, vertically centred within the (possibly tall) row.
        const xPos = align === 'right' ? cx + col.width - 8 : cx + 8
        ctx.textAlign = align === 'right' ? 'right' : 'left'
        paintText(text, xPos, ry + rH / 2, textColor)
      }
      ctx.restore()

      // Active cell border — only the cursor cell, not every cell in range
      if (ri === opts.selectedRow && ci === opts.selectedCol) {
        ctx.strokeStyle = c.accent
        ctx.lineWidth   = 2
        ctx.strokeRect(cx + 1.5, ry + 1.5, col.width - 3, rH - 3)
      }

      // Cell right border
      ctx.strokeStyle = c.border
      ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
      ctx.beginPath()
      ctx.moveTo(cx + col.width - 0.5, ry)
      ctx.lineTo(cx + col.width - 0.5, ry + rH)
      ctx.stroke()

      cx += col.width
    }
  }

  // Outer rectangle border — drawn once after all cells, so the multi-cell
  // selection reads as a single coherent block (Excel's "marching ants"
  // minus the animation).
  if (isMultiCell && outerLeft < outerRight && outerTop < outerBottom) {
    ctx.strokeStyle = c.accent
    ctx.lineWidth   = 2
    ctx.strokeRect(outerLeft + 0.5, outerTop + 0.5, outerRight - outerLeft - 1, outerBottom - outerTop - 1)
  }

  ctx.restore()

  // ── Pinned rows ───────────────────────────────────────────────────────────────
  // Sit above the aggregate row when one is present, otherwise at the bottom.
  if (pinnedRows.length > 0) {
    const pinnedY = H - pinnedH - aggH

    ctx.strokeStyle = c.border
    ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
    ctx.beginPath()
    ctx.moveTo(0, pinnedY - 0.5)
    ctx.lineTo(W, pinnedY - 0.5)
    ctx.stroke()

    for (let ri = 0; ri < pinnedRows.length; ri++) {
      const row = pinnedRows[ri]
      const ry  = pinnedY + ri * rowHeight

      ctx.fillStyle = 'rgba(0,0,0,0.35)'
      ctx.fillRect(0, ry, W, rowHeight)

      let cx = -scrollX
      for (let ci = 0; ci < cols.length; ci++) {
        const col = cols[ci]

        if (cx + col.width <= 0) { cx += col.width; continue }
        if (cx >= W) break

        const rawStyle  = opts.getCellStyle(col, row)
        const textColor = (rawStyle.color as string) ?? c.text
        const align     = (rawStyle.textAlign as string) ?? 'left'
        const text      = opts.formatCell(col, row)

        ctx.save()
        ctx.beginPath()
        ctx.rect(cx + 1, ry, col.width - 2, rowHeight)
        ctx.clip()

        ctx.font         = `bold ${FONT_SIZE}px system-ui, -apple-system, sans-serif`
        ctx.fillStyle    = textColor
        ctx.textBaseline = 'middle'

        if (align === 'right') {
          ctx.textAlign = 'right'
          ctx.fillText(text, cx + col.width - 8, ry + rowHeight / 2)
        } else {
          ctx.textAlign = 'left'
          ctx.fillText(text, cx + 8, ry + rowHeight / 2)
        }
        ctx.restore()

        ctx.strokeStyle = c.border
        ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
        ctx.beginPath()
        ctx.moveTo(cx + col.width - 0.5, ry)
        ctx.lineTo(cx + col.width - 0.5, ry + rowHeight)
        ctx.stroke()

        cx += col.width
      }

      ctx.strokeStyle = c.border
      ctx.lineWidth   = 1.5   // 1.5 survives bilinear sampling under barrel curve; 1 fades
      ctx.beginPath()
      ctx.moveTo(0, ry + rowHeight - 0.5)
      ctx.lineTo(W, ry + rowHeight - 0.5)
      ctx.stroke()
    }
  }

  // ── Aggregate row ─────────────────────────────────────────────────────────────
  if (opts.aggregateRow) {
    const aggY = H - aggH

    // Background — accent-tinted so the agg row reads as a "totals" band
    // distinct from the alternating-row body and the pinned rows.
    ctx.fillStyle = hexToRgba(c.accent, 0.10)
    ctx.fillRect(0, aggY, W, aggH)

    // Top border separator
    ctx.strokeStyle = c.accent
    ctx.lineWidth   = 1.5
    ctx.beginPath()
    ctx.moveTo(0, aggY - 0.5)
    ctx.lineTo(W, aggY - 0.5)
    ctx.stroke()

    let cx = -scrollX
    for (let ci = 0; ci < cols.length; ci++) {
      const col = cols[ci]
      if (cx + col.width <= 0) { cx += col.width; continue }
      if (cx >= W) break

      const rawStyle = opts.getCellStyle(col, opts.aggregateRow)
      const align    = (rawStyle.textAlign as string) ?? 'left'
      const text     = opts.aggregateRow[col.colId] ?? ''

      ctx.save()
      ctx.beginPath()
      ctx.rect(cx + 1, aggY, col.width - 2, aggH)
      ctx.clip()

      ctx.font         = `bold ${FONT_SIZE}px system-ui, -apple-system, sans-serif`
      ctx.fillStyle    = c.accent
      ctx.textBaseline = 'middle'

      if (glow) {
        ctx.shadowColor = c.accent
        ctx.shadowBlur  = 8
      }

      if (align === 'right') {
        ctx.textAlign = 'right'
        ctx.fillText(text, cx + col.width - 8, aggY + aggH / 2)
      } else {
        ctx.textAlign = 'left'
        ctx.fillText(text, cx + 8, aggY + aggH / 2)
      }
      ctx.shadowBlur = 0
      ctx.restore()

      // Column dividers (subtle)
      ctx.strokeStyle = c.border
      ctx.lineWidth   = 1
      ctx.beginPath()
      ctx.moveTo(cx + col.width - 0.5, aggY)
      ctx.lineTo(cx + col.width - 0.5, aggY + aggH)
      ctx.stroke()

      cx += col.width
    }
  }

  // Close outer canvas clip
  ctx.restore()
}

// ── Utilities ──────────────────────────────────────────────────────────────────

function hexToRgba(hex: string, alpha: number): string {
  // Handles #rrggbb and rgba(...) passthrough
  if (hex.startsWith('rgba') || hex.startsWith('rgb')) {
    return hex.replace(/[\d.]+\)$/, `${alpha})`)
  }
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}


// ── Overlay surfaces (0.6) ────────────────────────────────────────────────────
// Floating widgets drawn INTO the offscreen canvas AFTER the body pass, so they
// ride the same warp shader as the panel itself — a DOM popup floats flat over
// a curved screen and looks off-world at high bend. First citizen: the header
// filter popup. Contract: layout + draw + hit all in CANVAS space; hit runs
// BEFORE the grid's own paths; fixed-px affordances widen by the local warp
// density (the hitScaleX pattern).

export interface OverlayBox { x: number; y: number; w: number; h: number }
export interface FilterPopupLayout { box: OverlayBox; input: OverlayBox; clear: OverlayBox | null }

const POPUP_W = 190
const POPUP_H = 34

/** Canvas-space popup geometry, anchored under the column's header, clamped to the panel. */
export function layoutFilterPopup(canvasW: number, anchorX: number, hasValue: boolean): FilterPopupLayout {
  const x = Math.max(4, Math.min(anchorX, canvasW - POPUP_W - 4))
  const y = HEADER_H + 6
  const clearW = hasValue ? 26 : 0
  return {
    box:   { x, y, w: POPUP_W, h: POPUP_H },
    input: { x: x + 9, y: y + 5, w: POPUP_W - 18 - clearW, h: POPUP_H - 10 },
    clear: hasValue ? { x: x + POPUP_W - 28, y, w: 28, h: POPUP_H } : null,
  }
}

const inBox = (cx: number, cy: number, b: OverlayBox, padX = 0) =>
  cx >= b.x - padX && cx <= b.x + b.w + padX && cy >= b.y && cy <= b.y + b.h

/** Which popup zone a canvas point is over. `scale` widens the ✕ like the header icons. */
export function hitFilterPopup(cx: number, cy: number, l: FilterPopupLayout, scale = 1): 'input' | 'clear' | 'inside' | 'outside' {
  if (l.clear && inBox(cx, cy, l.clear, 4 * (scale - 1))) return 'clear'
  if (inBox(cx, cy, l.input)) return 'input'
  if (inBox(cx, cy, l.box)) return 'inside'
  return 'outside'
}

/** Draw the popup: panel + value/placeholder + caret + optional ✕. Value overflow keeps the TAIL visible (that's where the caret is). */
export function drawFilterPopup(
  ctx: CanvasRenderingContext2D,
  l: FilterPopupLayout,
  value: string,
  caretOn: boolean,
  colors: GridColors,
): void {
  const { box, input, clear } = l
  ctx.save()
  // panel — solid ground even on the transparent 'none' theme, accent-keyed frame
  ctx.fillStyle = 'rgba(8,12,22,0.94)'
  ctx.strokeStyle = colors.accent
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1, 4)
  ctx.fill()
  ctx.stroke()
  // input well
  ctx.fillStyle = 'rgba(255,255,255,0.05)'
  ctx.beginPath()
  ctx.roundRect(input.x, input.y, input.w, input.h, 3)
  ctx.fill()
  // text (clip to the well; keep the tail when overflowing)
  ctx.beginPath()
  ctx.rect(input.x, input.y, input.w, input.h)
  ctx.clip()
  ctx.font = gridCellFont()
  ctx.textBaseline = 'middle'
  const ty = input.y + input.h / 2 + 1
  const pad = 5
  if (value) {
    ctx.fillStyle = colors.text
    const tw = ctx.measureText(value).width
    const tx = tw > input.w - 2 * pad - 2 ? input.x + input.w - pad - 2 - tw : input.x + pad
    ctx.fillText(value, tx, ty)
    if (caretOn) {
      ctx.fillStyle = colors.accent
      ctx.fillRect(Math.min(tx + tw + 1, input.x + input.w - pad), input.y + 4, 1.5, input.h - 8)
    }
  } else {
    ctx.fillStyle = colors.textHeader
    ctx.fillText('Filter…', input.x + pad, ty)
    if (caretOn) {
      ctx.fillStyle = colors.accent
      ctx.fillRect(input.x + pad, input.y + 4, 1.5, input.h - 8)
    }
  }
  ctx.restore()
  // ✕ clear
  if (clear) {
    ctx.save()
    ctx.font = gridCellFont()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillStyle = colors.textHeader
    ctx.fillText('✕', clear.x + clear.w / 2, clear.y + clear.h / 2 + 1)
    ctx.restore()
  }
}

// ── Barrel-distortion hit-testing ─────────────────────────────────────────────

/**
 * Forward barrel formula — same as the GLSL shader. `strength` is SIGNED:
 * positive = convex (barrel), negative = concave (pincushion); the math is
 * mirrored magnitude (no fold-over within the ±0.55 strength range the
 * curvatureToStrength mapping produces). Callers must derive strength via
 * lensShader.curvatureToStrength so CPU hit-testing matches the GPU pixels.
 * UV: x∈[0,1] left→right, y∈[0,1] bottom→top (Three.js convention).
 */
export function applyBarrel(uvX: number, uvY: number, strength: number): [number, number] {
  const ccX = uvX - 0.5
  const ccY = uvY - 0.5
  const as  = Math.abs(strength)
  const dist = (ccX * ccX + ccY * ccY) * as
  if (strength < 0) {
    // concave: FAITHFUL shader mirror (full Y, no legacy attenuation) — the
    // fit-to-content rescale overshoots [0,1] near edge midpoints, and an
    // attenuated Y would misreport those as content (or corners as bezel),
    // desynchronizing clicks from pixels. See the GLSL barrel() comment.
    const cd = 0.5 * as
    const cp = 0.5 * (1 + cd) * cd
    const k  = 1 / (1 - 2 * cp)
    const mx = (ccX + ccX * (1 + dist) * dist * -1) * k
    const my = (ccY + ccY * (1 + dist) * dist * -1) * k
    return [0.5 + mx, 0.5 + my]
  }
  const dx = ccX * (1 + dist) * dist
  const dy = ccY * (1 + dist) * dist
  // FAITHFUL shader mirror — the full bend on BOTH axes. (This used to scale Y by 0.15, a leftover
  // from a shader that attenuated convex Y; every shader now applies it in full, so clicks near
  // the top/bottom of a convex panel landed up to ~0.15 of the height away from the pixel drawn.)
  return [uvX + dx, uvY + dy]
}

/**
 * Map a screen pixel (sx, sy — y=0 at top of canvas element) to the
 * offscreen canvas2d coordinate that is visually displayed there.
 * Returns [-1,-1] when the position is in the black bezel region.
 */
export function screenToCanvas(
  sx: number, sy: number,
  W:  number, H:  number,
  strength: number,
  texW = W, texH = H,
): [number, number] {
  const uvX = sx / W
  const uvY = 1 - sy / H                          // Three.js UV: y=1 at top

  const [buvX, buvY] = applyBarrel(uvX, uvY, strength)

  if (buvX < 0 || buvX > 1 || buvY < 0 || buvY > 1) return [-1, -1]

  // flipY=true (Three.js default): UV y=1 → canvas row 0 (top). texW/texH are
  // the TEXTURE (offscreen content) dims — wider than W/H when the bend-field
  // gain is rendering extra columns into the same screen space.
  return [buvX * texW, (1 - buvY) * texH]
}

// ── Column geometry (no horizontal scroll — cols fill width) ──────────────────

/** Canvas-space left edge of column ci (scrollX removed — always 0) */
export function colLeft(ci: number, cols: ResolvedCol[]): number {
  let x = 0
  for (let i = 0; i < ci; i++) x += cols[i].width
  return x
}

/** the column-menu icon's zone, px from a column's right edge (the resize handle owns the last 6) */
export const MENU_ICON_W = 18

/** Is canvas x over the filter icon (right 24px) of a column? `rightPad` (px) is the room kept for the column-menu icon. */
export function isOnFilterIcon(cx: number, colStartX: number, colWidth: number, scale = 1, rightPad = 0): boolean {
  const right = colStartX + colWidth - rightPad * scale
  return cx >= right - 24 * scale && cx < right
}

/** Is canvas x over the column-menu icon (the ⋮ at the far right, just inside the resize handle) of a column? */
export function isOnMenuIcon(cx: number, colStartX: number, colWidth: number, scale = 1): boolean {
  const right = colStartX + colWidth
  return colWidth > MENU_ICON_W * 2 && cx >= right - MENU_ICON_W * scale && cx < right - 6 * scale
}

/** A header drag in progress, for the overlay: the column being dragged, where the pointer is (content x), whether releasing now would HIDE it, and where it would land (content x of the insertion line, or null). */
export interface ColumnDragView { colId: string; x: number; hide: boolean; dropX: number | null }

/**
 * The header-drag overlay, drawn over the finished grid (LOGICAL px, scrollX removed by the caller passing canvas-space x):
 * the dragged column's header dimmed where it was, a ghost header riding the pointer, and an insertion line where it would drop —
 * or, when the pointer is above the headers, the ghost turns red ("✕ HIDE") and the line goes.
 */
export function drawColumnDrag(ctx: CanvasRenderingContext2D, W: number, cols: ResolvedCol[], scrollX: number, drag: ColumnDragView, c: GridColors) {
  const ci = cols.findIndex(k => k.colId === drag.colId)
  if (ci < 0) return
  const col = cols[ci]
  const left = colLeft(ci, cols) - scrollX
  ctx.save()
  ctx.beginPath(); ctx.rect(0, 0, W, HEADER_H + 40); ctx.clip()
  // where it was: dimmed
  ctx.globalAlpha = 0.45; ctx.fillStyle = '#000'; ctx.fillRect(left, 0, col.width, HEADER_H); ctx.globalAlpha = 1
  // the ghost
  const gw = Math.min(Math.max(col.width, 90), 180), gx = Math.max(0, Math.min(W - gw, drag.x - scrollX - gw / 2)), gy = drag.hide ? 2 : 4
  const tint = drag.hide ? '#e5484d' : c.accent
  ctx.globalAlpha = 0.92; ctx.fillStyle = c.headerBg; ctx.fillRect(gx, gy, gw, HEADER_H - 6)
  ctx.globalAlpha = 1; ctx.strokeStyle = tint; ctx.lineWidth = 1.5; ctx.strokeRect(gx + 0.5, gy + 0.5, gw - 1, HEADER_H - 7)
  ctx.font = `bold ${HDR_FONT_SIZE}px system-ui, -apple-system, sans-serif`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = tint
  const label = drag.hide ? '✕ HIDE' : (col.colDef.headerName ?? col.colId).toUpperCase()
  ctx.fillText(label, gx + 8, gy + (HEADER_H - 6) / 2)
  // the insertion line
  if (!drag.hide && drag.dropX !== null) {
    const x = Math.max(1, Math.min(W - 1, drag.dropX - scrollX))
    ctx.strokeStyle = c.accent; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, 1); ctx.lineTo(x, HEADER_H + 30); ctx.stroke()
  }
  ctx.restore()
}

/** Is canvas x over the resize handle (right 6px) of a column? `scale` widens the
 *  zone by the LOCAL canvas-px-per-screen-px factor so the on-screen target keeps
 *  its size under distortion (deep concave shrinks center targets ~35%). */
export function isOnResizeHandle(cx: number, colStartX: number, colWidth: number, scale = 1): boolean {
  const right = colStartX + colWidth
  return cx >= right - 6 * scale && cx <= right + 1 * scale
}

/** Hit-test a canvas-space coordinate → grid location */
export function hitTest(
  cx: number, cy: number,
  cols:        ResolvedCol[],
  rowCount:    number,
  rowHeight:   number,
  scrollY:     number,
  canvasH:     number,
  pinnedCount: number,
  scrollX:     number,
  hasAggRow:   boolean = false,
  rowHeights?: number[],
): { area: 'header' | 'body' | 'pinned' | 'agg' | 'none', colIdx: number, rowIdx: number } {
  const contentX = cx + scrollX   // map canvas x → content x
  let colIdx = -1
  let x = 0
  for (let ci = 0; ci < cols.length; ci++) {
    if (contentX >= x && contentX < x + cols[ci].width) { colIdx = ci; break }
    x += cols[ci].width
  }

  if (cy < HEADER_H) return { area: 'header', colIdx, rowIdx: -1 }

  const aggH = hasAggRow ? AGG_ROW_H : 0
  if (aggH > 0 && cy >= canvasH - aggH) {
    return { area: 'agg', colIdx, rowIdx: -1 }
  }

  const pinnedH = pinnedCount * rowHeight
  if (pinnedH > 0 && cy >= canvasH - pinnedH - aggH) {
    const rowIdx = Math.floor((cy - (canvasH - pinnedH - aggH)) / rowHeight)
    return { area: 'pinned', colIdx, rowIdx }
  }

  const bodyY  = cy - HEADER_H + scrollY
  const rowIdx = (rowHeights && rowHeights.length === rowCount)
    ? rowAtOffset(buildRowOffsets(rowHeights, rowCount), bodyY)
    : Math.floor(bodyY / rowHeight)
  if (rowIdx >= 0 && rowIdx < rowCount) return { area: 'body', colIdx, rowIdx }

  return { area: 'none', colIdx: -1, rowIdx: -1 }
}
