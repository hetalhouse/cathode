/**
 * DisplayMenu3D — the right-click "Display" menu, drawn IN the scene.
 *
 * A stage panel's CRT look (scan lines, glow, the hover magnifier, the screen bend) is a handful of switches; this is the menu that flips them,
 * as a small canvas-textured quad that sits on the panel's own plane, a hair in front of it, so it bends, tilts and orbits with the panel
 * instead of floating over the page as DOM. It owns the drawing, the layout and the hit-testing; the stage owns when it opens and what a row does.
 */
import * as THREE from 'three'

/** what the menu switches on a panel */
export interface PanelDisplay { curvature: number; scanlines: boolean; glow: boolean; magnify: boolean }

/** a row the menu can act on: the three switches, the bend stepper, and — on a panel whose content has columns — `col:<id>` (restore that column) and `cols-all` (restore every hidden column) */
export type MenuRow = 'scanlines' | 'glow' | 'magnify' | 'curve-' | 'curve+' | 'cols-all' | `col:${string}`

/** a hidden column the menu offers to restore */
export interface ColumnItem { id: string; label: string }

export interface MenuColors {
  bg: string; border: string; text: string; muted: string; accent: string; hover: string; divider: string
}
export const DEFAULT_MENU_COLORS: MenuColors = {
  bg: '#0d1520', border: '#2a3a50', text: '#c0d0e0', muted: '#6a7f96', accent: '#40a0f0', hover: 'rgba(255,255,255,0.07)', divider: '#1e2a3a',
}

/** the bend range and step (the 2D menu's: -40 concave … 40 convex, 2 per press) */
export const CURVE_MIN = -40, CURVE_MAX = 40, CURVE_STEP = 2

const W = 188, HEAD_H = 26, ROW_H = 24, CURVE_H = 30, HINT_H = 24
const BASE_H = HEAD_H + ROW_H * 3 + CURVE_H + HINT_H
// the COLUMNS section (only for a panel whose content has columns): a band, then a restore row per hidden column
const COLS_HEAD_H = 22, MAX_COL_ROWS = 6
// the menu wears the panels' own chrome: the title bar's mono type, a double rule, scan lines — not a web popup
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const FONT = `11px ${MONO}`, SMALL = `9px ${MONO}`, BOLD_SMALL = `bold 9px ${MONO}`
const SHADOW = 14                                  // px of soft shadow round the menu (its own plane, behind it)
// the bend buttons: BTN x BTN boxes at the row's right edge, the value between them
const BTN = 22, BTN_PAD = 10

export class DisplayMenu3D {
  readonly mesh: THREE.Mesh
  /** a soft drop shadow on its own plane just behind the menu: it floats ABOVE the panel (parallax when you orbit), not painted on it */
  private shadow: THREE.Mesh
  panel: import('./CathodeStage3D').Panel3D | null = null
  private canvas = document.createElement('canvas')
  private texture: THREE.CanvasTexture
  private colors: MenuColors
  private display: PanelDisplay = { curvature: 0, scanlines: false, glow: false, magnify: false }
  private hover: MenuRow | null = null
  /** the menu's height in px: BASE_H, plus the COLUMNS section when the panel has columns */
  private h = BASE_H
  /** the panel's hidden columns (null: the panel has no columns, so no section) */
  private cols: ColumnItem[] | null = null
  /** the top-left corner asked for, in the panel's body px (the menu stays there while its height changes) */
  private anchor = { x: 0, y: 0 }
  private dpr = Math.min(window.devicePixelRatio || 1, 2)

  constructor(private ppu: number, colors: Partial<MenuColors> = {}) {
    this.colors = { ...DEFAULT_MENU_COLORS, ...colors }
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W / ppu, BASE_H / ppu),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
    )
    this.mesh.renderOrder = 1_000_000          // above every panel, whoever was raised last
    this.mesh.visible = false
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry((W + SHADOW * 2) / ppu, (BASE_H + SHADOW * 2) / ppu), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    this.shadow.renderOrder = 999_999; this.shadow.position.z = -0.04
    this.mesh.add(this.shadow)
    this.layout(BASE_H)
  }

  /** (re)build the canvas, the textures and the quads for a menu `h` px tall (the height changes with the COLUMNS section) */
  private layout(h: number) {
    this.h = h
    const d = this.dpr, ppu = this.ppu
    this.canvas.width = Math.round(W * d); this.canvas.height = Math.round(h * d)
    this.texture.dispose()
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    const mm = this.mesh.material as THREE.MeshBasicMaterial; mm.map = this.texture; mm.needsUpdate = true
    this.mesh.geometry.dispose(); this.mesh.geometry = new THREE.PlaneGeometry(W / ppu, h / ppu)
    const sc = document.createElement('canvas'); sc.width = Math.round((W + SHADOW * 2) * d); sc.height = Math.round((h + SHADOW * 2) * d)
    const sx = sc.getContext('2d')!; sx.scale(d, d)
    sx.shadowColor = 'rgba(0,0,0,0.55)'; sx.shadowBlur = SHADOW * 0.8; sx.shadowOffsetY = SHADOW * 0.3; sx.fillStyle = '#000'; sx.fillRect(SHADOW, SHADOW, W, h)
    const sm = this.shadow.material as THREE.MeshBasicMaterial
    sm.map?.dispose(); sm.map = new THREE.CanvasTexture(sc); sm.map.colorSpace = THREE.SRGBColorSpace; sm.needsUpdate = true
    this.shadow.geometry.dispose(); this.shadow.geometry = new THREE.PlaneGeometry((W + SHADOW * 2) / ppu, (h + SHADOW * 2) / ppu)
  }

  /** the COLUMNS section's rows: a restore row per hidden column (up to MAX_COL_ROWS), a "+N more" note, and "restore all" */
  private colRows(): { row: MenuRow | null; label: string; muted?: boolean }[] {
    const cols = this.cols ?? []
    if (!cols.length) return [{ row: null, label: 'NONE HIDDEN', muted: true }]
    const out: { row: MenuRow | null; label: string; muted?: boolean }[] = cols.slice(0, MAX_COL_ROWS).map(k => ({ row: `col:${k.id}` as MenuRow, label: `↺ ${k.label.toUpperCase()}` }))
    if (cols.length > MAX_COL_ROWS) out.push({ row: null, label: `+${cols.length - MAX_COL_ROWS} MORE`, muted: true })
    if (cols.length >= 2) out.push({ row: 'cols-all', label: '↺ RESTORE ALL' })
    return out
  }
  private heightFor(cols: ColumnItem[] | null) { return BASE_H + (cols ? COLS_HEAD_H + (cols.length ? Math.min(cols.length, MAX_COL_ROWS) + (cols.length > MAX_COL_ROWS ? 1 : 0) + (cols.length >= 2 ? 1 : 0) : 1) * ROW_H : 0) }
  /** the y (menu px) where the COLUMNS section starts, i.e. just under the bend row */
  private static readonly COLS_Y = HEAD_H + ROW_H * 3 + CURVE_H

  /** the menu is open on the SCENE (right-click on empty space), acting on every visible panel: the parent it hangs from, and how to ask the stage to redraw */
  scene: THREE.Object3D | null = null
  private redraw: (() => void) | null = null
  get all() { return !!this.scene }
  get isOpen() { return !!this.panel || !!this.scene }
  static readonly width = W
  /** the menu's current height in px (it grows with the COLUMNS section) */
  get height() { return this.h }

  setColors(c: Partial<MenuColors>) { this.colors = { ...this.colors, ...c }; if (this.panel) this.draw() }

  /** open on `panel`, with its top-left corner at (x, y) in the panel's BODY px (clamped to stay inside the body) */
  open(panel: import('./CathodeStage3D').Panel3D, x: number, y: number, display: PanelDisplay) {
    this.close()
    this.panel = panel
    this.display = { ...display }
    this.hover = null
    this.anchor = { x, y }
    this.cols = panel.content.columns ? panel.content.columns.hidden().map(k => ({ id: k.id, label: k.label })) : null
    this.layout(this.heightFor(this.cols))
    this.place()
    panel.group.add(this.mesh)
    this.mesh.visible = true
    this.draw()
  }

  /** put the menu's top-left at the asked-for point of the panel's body, clamped to stay inside it */
  private place() {
    const panel = this.panel; if (!panel) return
    const bw = panel.content.width, bh = panel.content.height
    const cx = Math.max(4, Math.min(this.anchor.x, bw - W - 4)), cy = Math.max(4, Math.min(this.anchor.y, bh - this.h - 4))
    this.mesh.position.set((cx + W / 2 - bw / 2) / this.ppu, (bh / 2 - (cy + this.h / 2)) / this.ppu, 0.06)   // (lifted well off the panel's plane)
  }

  /** the panel's hidden columns changed (one was restored): re-read the list, resize and redraw in place */
  refreshColumns() {
    const panel = this.panel; if (!panel?.content.columns) return
    this.cols = panel.content.columns.hidden().map(k => ({ id: k.id, label: k.label }))
    const h = this.heightFor(this.cols)
    if (h !== this.h) { this.layout(h); this.place() }
    this.hover = null
    this.draw()
  }

  /** open on the SCENE at a world point (the menu's top-left corner), for every visible panel at once */
  openAll(scene: THREE.Object3D, at: THREE.Vector3, display: PanelDisplay, redraw: () => void) {
    this.close()
    this.scene = scene; this.redraw = redraw
    this.display = { ...display }
    this.hover = null
    this.cols = null
    this.layout(BASE_H)
    this.mesh.position.set(at.x + W / 2 / this.ppu, at.y - BASE_H / 2 / this.ppu, at.z + 0.06)
    scene.add(this.mesh)
    this.mesh.visible = true
    this.draw()
  }

  close() {
    if (this.panel) this.panel.group.remove(this.mesh)
    if (this.scene) this.scene.remove(this.mesh)
    this.mesh.visible = false
    this.panel = null; this.scene = null; this.redraw = null
    this.hover = null
  }

  update(display: PanelDisplay) { this.display = { ...display }; this.draw() }
  setHover(row: MenuRow | null) { if (row !== this.hover) { this.hover = row; this.draw() } }

  /** the row under a point of the menu's own UV (y up), or null (header, divider, hint) */
  rowAtUV(u: number, v: number): MenuRow | null {
    const x = u * W, y = (1 - v) * this.h
    const y0 = y - HEAD_H
    if (y0 < 0) return null
    if (y0 < ROW_H * 3) return (['scanlines', 'glow', 'magnify'] as const)[Math.floor(y0 / ROW_H)]
    const yc = y0 - ROW_H * 3
    if (yc < CURVE_H) {
      if (x >= W - BTN_PAD - BTN) return 'curve+'
      if (x >= W - BTN_PAD - BTN - 54 - BTN && x < W - BTN_PAD - BTN - 54) return 'curve-'
    }
    if (this.cols) {                                       // the COLUMNS section: a band, then its rows
      const yr = y - DisplayMenu3D.COLS_Y - COLS_HEAD_H
      const rows = this.colRows()
      if (yr >= 0 && yr < rows.length * ROW_H) return rows[Math.floor(yr / ROW_H)].row
    }
    return null
  }

  /** the CENTRE of a row in the menu's own px (for tests / tours) */
  rowCentre(row: MenuRow): { x: number; y: number } {
    if (row === 'cols-all' || row.startsWith('col:')) {
      const i = this.colRows().findIndex(r => r.row === row)
      return { x: 90, y: DisplayMenu3D.COLS_Y + COLS_HEAD_H + ROW_H * (Math.max(0, i) + 0.5) }
    }
    switch (row) {
      case 'scanlines': return { x: 90, y: HEAD_H + ROW_H * 0.5 }
      case 'glow':      return { x: 90, y: HEAD_H + ROW_H * 1.5 }
      case 'magnify':   return { x: 90, y: HEAD_H + ROW_H * 2.5 }
      case 'curve-':    return { x: W - BTN_PAD - BTN - 54 - BTN / 2, y: HEAD_H + ROW_H * 3 + CURVE_H / 2 }
      case 'curve+':    return { x: W - BTN_PAD - BTN / 2, y: HEAD_H + ROW_H * 3 + CURVE_H / 2 }
    }
    return { x: 90, y: HEAD_H }
  }

  private draw() {
    const d = Math.min(window.devicePixelRatio || 1, 2), c = this.colors
    const ctx = this.canvas.getContext('2d')!
    ctx.setTransform(d, 0, 0, d, 0, 0)
    const H = this.h
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H)
    ctx.textBaseline = 'middle'

    // header: DISPLAY ........ curve: N
    ctx.fillStyle = c.accent; ctx.globalAlpha = 0.12; ctx.fillRect(1, 1, W - 2, HEAD_H - 2); ctx.globalAlpha = 1   // a title-bar band
    ctx.fillStyle = c.accent; ctx.font = BOLD_SMALL
    ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '2px'
    ctx.textAlign = 'left'; ctx.fillText(this.scene ? '● ALL PANELS' : '● DISPLAY', 10, HEAD_H / 2)
    ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'
    ctx.fillStyle = c.muted; ctx.font = SMALL; ctx.textAlign = 'right'
    ctx.fillText(`CURVE ${this.display.curvature}`, W - 10, HEAD_H / 2)
    ctx.strokeStyle = c.divider; ctx.beginPath(); ctx.moveTo(0, HEAD_H - 0.5); ctx.lineTo(W, HEAD_H - 0.5); ctx.stroke()

    // the three switches: a box, a check when on, a label
    const rows: [MenuRow, string, boolean][] = [
      ['scanlines', 'SCAN LINES', this.display.scanlines], ['glow', 'GLOW', this.display.glow], ['magnify', 'MAGNIFY (LENS)', this.display.magnify],
    ]
    rows.forEach(([row, label, on], i) => {
      const y = HEAD_H + i * ROW_H
      if (this.hover === row) { ctx.fillStyle = c.hover; ctx.fillRect(1, y, W - 2, ROW_H) }
      const bx = 10, by = y + (ROW_H - 12) / 2
      ctx.strokeStyle = on ? c.accent : c.muted; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, 11, 11)   // a hard square, like the title-bar buttons
      if (on) { ctx.fillStyle = c.accent; ctx.fillRect(bx + 2.5, by + 2.5, 7, 7) }
      ctx.fillStyle = c.text; ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillText(label, 30, y + ROW_H / 2)
    })

    // the bend stepper:  Bend ..... [-]  -12  [+]
    const yc = HEAD_H + ROW_H * 3
    ctx.strokeStyle = c.divider; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yc + 0.5); ctx.lineTo(W, yc + 0.5); ctx.stroke()
    ctx.fillStyle = c.text; ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillText('BEND', 10, yc + CURVE_H / 2)
    const btn = (row: 'curve-' | 'curve+', x: number, plus: boolean) => {
      const by = yc + (CURVE_H - BTN) / 2
      if (this.hover === row) { ctx.fillStyle = c.hover; ctx.fillRect(x, by, BTN, BTN) }
      ctx.strokeStyle = this.hover === row ? c.accent : c.border; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, by + 0.5, BTN - 1, BTN - 1)
      ctx.strokeStyle = c.text; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath()
      ctx.moveTo(x + 6, by + BTN / 2); ctx.lineTo(x + BTN - 6, by + BTN / 2)
      if (plus) { ctx.moveTo(x + BTN / 2, by + 6); ctx.lineTo(x + BTN / 2, by + BTN - 6) }
      ctx.stroke()
    }
    const xPlus = W - BTN_PAD - BTN, xMinus = xPlus - 54 - BTN
    btn('curve-', xMinus, false); btn('curve+', xPlus, true)
    ctx.fillStyle = c.text; ctx.font = FONT; ctx.textAlign = 'center'; ctx.fillText(String(this.display.curvature), xMinus + BTN + 27, yc + CURVE_H / 2)

    // the COLUMNS section: restore what was dragged out of view
    let yh = yc + CURVE_H
    if (this.cols) {
      ctx.strokeStyle = c.divider; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yh + 0.5); ctx.lineTo(W, yh + 0.5); ctx.stroke()
      ctx.fillStyle = c.accent; ctx.globalAlpha = 0.12; ctx.fillRect(1, yh + 1, W - 2, COLS_HEAD_H - 2); ctx.globalAlpha = 1
      ctx.fillStyle = c.accent; ctx.font = BOLD_SMALL; ctx.textAlign = 'left'
      ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '2px'
      ctx.fillText('● COLUMNS', 10, yh + COLS_HEAD_H / 2)
      ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'
      ctx.fillStyle = c.muted; ctx.font = SMALL; ctx.textAlign = 'right'; ctx.fillText(`HIDDEN ${this.cols.length}`, W - 10, yh + COLS_HEAD_H / 2)
      yh += COLS_HEAD_H
      for (const r of this.colRows()) {
        if (r.row && this.hover === r.row) { ctx.fillStyle = c.hover; ctx.fillRect(1, yh, W - 2, ROW_H) }
        ctx.fillStyle = r.muted ? c.muted : r.row === 'cols-all' ? c.accent : c.text; ctx.font = FONT; ctx.textAlign = 'left'
        let label = r.label; while (ctx.measureText(label).width > W - 20 && label.length > 4) label = label.slice(0, -2) + '…'
        ctx.fillText(label, 10, yh + ROW_H / 2)
        yh += ROW_H
      }
    }

    // hint
    ctx.strokeStyle = c.divider; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yh + 0.5); ctx.lineTo(W, yh + 0.5); ctx.stroke()
    ctx.fillStyle = c.muted; ctx.font = SMALL; ctx.textAlign = 'left'
    ctx.fillText(this.cols ? 'DRAG A HEADER UP TO HIDE IT' : 'CMD+SHIFT +/−  BENDS THE PANEL', 10, yh + HINT_H / 2)

    // the CRT look: scan lines over the whole menu, and a double rule (an outer line, an inner one in the accent)
    ctx.fillStyle = '#000'; ctx.globalAlpha = 0.09
    for (let y = 1; y < H; y += 3) ctx.fillRect(0, y, W, 1)
    ctx.globalAlpha = 1
    ctx.strokeStyle = c.border; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, W - 1, H - 1)
    ctx.strokeStyle = c.accent; ctx.globalAlpha = 0.35; ctx.strokeRect(2.5, 2.5, W - 5, H - 5); ctx.globalAlpha = 1

    this.texture.needsUpdate = true
    this.panel?.invalidate(); this.redraw?.()
  }

  dispose() {
    this.close()
    this.mesh.geometry.dispose(); (this.mesh.material as THREE.MeshBasicMaterial).dispose(); this.texture.dispose()
    this.shadow.geometry.dispose(); const sm = this.shadow.material as THREE.MeshBasicMaterial; sm.map?.dispose(); sm.dispose()
  }
}
