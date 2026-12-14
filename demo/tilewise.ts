/**
 * Tilewise spike: Scrabble tiles + Wordle feedback, hung in a CathodeStage3D — a canvas board and rack (custom surfaces) and a cathode log.
 * The panels hang on ONE flat vertical wall (a classic layout: rules | board over rack | plays); the camera looks straight at it
 * and only zooms (wheel, toward the cursor; Esc pulls back to the whole wall) while a starfield and scrolling grids move behind.
 * The secret word comes from today's headlines (Wikipedia "In the news"); it is blanked out in the IN THE NEWS panel. Offline / ?seed= falls back to the word list.
 * Query: ?skip=1 skips the rules panel · ?curv=<-45..45> bend (default +18: convex, a bulging CRT; negative = concave dish) · ?seed=<text> fixed puzzle (default: today's) · ?decoys=<n> extra rack tiles (default 5) · ?news=0 turns today's headlines off (a ?seed= puzzle does too; ?news=1 forces them on)
 * Type letters / Backspace / Enter, or tap the rack. After a game, Enter (or NEW) starts a fresh puzzle.
 */
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CathodeStage3D } from '../src/CathodeStage3D'
import type { StageControls } from '../src/CathodeStage3D'
import { logContent } from '../src/panelContent'
import { LOG_THEME_COLORS } from '../src/CanvasLog'
import type { LogEntry } from '../src/CanvasLog'
import { VALID, scoreWord, addLetter, addTile, clear, curWord, hint, newGame, play, rngFrom, shuffleRack, shuffled, undo } from './tilewise/game'
import type { Game } from './tilewise/game'
import { boardContent } from './tilewise/board'
import { BOARD_H } from './tilewise/board'
import { BG, createBackdrop } from './tilewise/backdrop'
import { HELP_H, helpContent } from './tilewise/help'
import { NEWS_H, newsContent } from './tilewise/newsPanel'
import { candidates, fetchHeadlines } from './tilewise/news'
import type { Candidate } from './tilewise/news'
import { RACK_W, rackContent } from './tilewise/rack'
import type { RackAction } from './tilewise/rack'

const q = new URLSearchParams(location.search)
const curvature = Number(q.get('curv') ?? 18)      // convex by default: a bulging CRT picture inside a square bezel
const decoys = Number(q.get('decoys') ?? 5)
let seedSource = q.get('seed') ?? new Date().toISOString().slice(0, 10)

// today's news: headlines + the pool of puzzle words found in them (empty until the feed answers, or forever offline)
const useNews = q.get('news') === '1' || (q.get('news') !== '0' && !q.has('seed'))
const dateKey = new Date().toISOString().slice(0, 10)
let stories: string[] = []
let pool: Candidate[] = []
let poolAt = 0
let story = -1                                   // which headline the current secret came from (-1: the word list)
let newsStatus = useNews ? 'Loading today’s headlines…' : 'Headlines are off for this fixed puzzle (?seed= / ?news=0).'
function puzzleFrom(c: Candidate | undefined) { story = c ? c.story : -1; return newGame(seedSource, decoys, c?.word) }
let game: Game = puzzleFrom(undefined)
let entries: LogEntry[] = []
let plays = 0

const board = boardContent(() => game)
const rack = rackContent(() => game, onAction)
const help = helpContent(() => startPlaying())
const news = newsContent(() => ({ stories, story, secret: game.secret, over: game.over, won: game.won, status: newsStatus }))
// the log's own palette, registered as a theme so it matches the rest (violet panel, pink accent)
LOG_THEME_COLORS.synthwave = {
  bg: '#120826', text: '#f2e9ff', border: '#4a2b86', accent: '#ff5ccb', rowAlt: 'rgba(255,92,203,0.05)',
  levelInfo: '#b79bff', levelWarn: '#f5b83d', levelError: '#ff8fb0', levelDebug: '#7d6aa8', levelSuccess: '#7dffc4', timestamp: '#8c78c0',
}
const log = logContent({ width: RACK_W, height: 300, entries, theme: 'synthwave' as 'phosphor', formatTs: (ts) => `#${ts}` })

const stage = new CathodeStage3D({
  container: document.getElementById('stage')!,
  controls: (camera, el) => {
    const c = new OrbitControls(camera, el)
    c.enableRotate = false; c.enablePan = false          // the wall is fixed: no orbiting, no panning — just zoom in and pull back
    c.zoomToCursor = true; c.minDistance = 0.9; c.maxDistance = 12; c.zoomSpeed = 0.8
    return c as unknown as StageControls
  },
  cameraPosition: [0, 0, 5.2],
  background: BG,
  barStyle: 'cockpit',
  barColors: {
    bg: '#10062a', bgFocused: '#1a0b3d', line: '#4a2b86', lineFocused: '#ff5ccb', text: '#b79bff', textFocused: '#f2e9ff',
    box: '#4a2b86', boxFocused: '#7a52d6', accent: '#ff5ccb', accentText: '#fff0fb', title: '#ff9ee6', titleFocused: '#ffd0f4',
  },
  displayMenu: true,
  onPanelActivate: (id) => facePanel(id),
  onPanelControl: (id, control) => onControl(id, control),
})
const look = { curvature }
const FRAME = '#7a3fd0'          // the violet frame round each panel
const BOARD_Y = 0.35          // world units; panels are 360 px per unit
// one flat wall, z = 0, no rotation:   [ rules ] [ board ] [ plays ]      rack hangs centred under the board
const COL = RACK_W / 360 + 0.14                       // column pitch: a panel's width + a gap
const boardTop = BOARD_Y + BOARD_H / 720
stage.addPanel({ id: 'board', title: 'Tilewise', content: board, position: [0, BOARD_Y, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'help', title: 'How to win', content: help, position: [-COL, boardTop - HELP_H / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'rack', title: 'Rack', content: rack, position: [0, BOARD_Y - BOARD_H / 720 - 0.1 - rack.height / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'log', title: 'Plays', content: log, position: [COL, boardTop - 300 / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'news', title: 'In the news', content: news, position: [COL, boardTop - 300 / 360 - 0.1 - NEWS_H / 720, 0], look, border: FRAME, controls: ['maximize'] })

// the moving world behind the wall; it keeps the stage repainting, so it pauses with the tab and eases off for reduced-motion
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const backdrop = createBackdrop(stage.scene, { reduceMotion })
let lastT = performance.now()
const tick = (t: number) => { backdrop.update(Math.min(0.05, (t - lastT) / 1000)); lastT = t; stage.invalidate(); requestAnimationFrame(tick) }
requestAnimationFrame(tick)

// Double-click a title bar to zoom in on that panel; double-click it again (or press Esc) to go back to exactly where the camera was.
let faced: { id: string; back: ReturnType<typeof stage.getCameraPose> } | null = null
function facePanel(id: string) {
  if (faced?.id === id) { goBack(); return }
  const pose = stage.facingPose(id, { margin: 0.04 }); if (!pose) return
  faced = { id, back: faced?.back ?? stage.getCameraPose() }      // facing another panel keeps the ORIGINAL view to return to
  void stage.flyTo(pose, 700)
}
/** the title-bar button: □ zooms to the panel, and again goes back — the same as a double-click on its title bar. */
function onControl(id: string, control: string) {
  if (control === 'maximize') facePanel(id)
}
function goBack() { if (!faced) return; const b = faced.back; faced = null; void stage.flyTo(b, 700) }
const framePlay = () => { faced = null; const p = stage.framePose(['board', 'rack'], { margin: 0.14 }); if (p) void stage.flyTo(p, 700) }
const frameAll = () => { faced = null; const p = stage.framePose(undefined, { margin: 0.1 }); if (p) void stage.flyTo(p, 900) }
const skip = q.get('skip') === '1'
function startPlaying() { framePlay() }      // the rules stay on the wall, just out of frame; Esc pulls back to see them again
if (skip) startPlaying()
else { const pose = stage.facingPose('help', { margin: 0.1 }); if (pose) void stage.flyTo(pose, 700) }   // open on the rules; START flies to the game

function redraw() { board.redraw(); rack.redraw(); news.redraw() }

function doPlay() {
  if (game.over) { newPuzzle(); return }
  const gu = play(game, performance.now())
  if (gu) {
    plays++
    entries = [...entries, { ts: plays, level: game.won ? 'success' : game.over ? 'error' : 'info', text: `${gu.word.toUpperCase()}  +${gu.pts}   ${gu.res.map((r) => (r === 'hit' ? '■' : r === 'near' ? '◧' : '□')).join('')}` }]
    log.update({ entries })
    backdrop.pulse()
    if (game.won) { backdrop.warp(true); setTimeout(() => backdrop.warp(false), 3200) }
    if (game.over && story >= 0) {
      entries = [...entries, { ts: plays, level: 'info', text: `${game.secret.toUpperCase()} — ${stories[story]}` }]
      log.update({ entries })
    }
    if (game.over) setTimeout(frameAll, 1400)
  }
  redraw()
}
function newPuzzle() {
  seedSource = `${Date.now()}-${Math.random()}`
  game = puzzleFrom(pool.length ? pool[poolAt++ % pool.length] : undefined); entries = []; plays = 0; log.update({ entries })
  backdrop.warp(false); redraw(); framePlay()
}
function onAction(a: RackAction) {
  if (a.type === 'tile') addTile(game, a.id)
  else if (a.name === 'play') return doPlay()
  else if (a.name === 'undo') undo(game)
  else if (a.name === 'clear') clear(game)
  else if (a.name === 'hint') hint(game)
  else shuffleRack(game)
  redraw()
}


window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Escape') { if (faced) goBack(); else frameAll() }
  else if (e.key === 'Enter') { e.preventDefault(); doPlay() }
  else if (e.key === 'Backspace') { undo(game); redraw() }
  else if (/^[a-z]$/i.test(e.key) && !game.over) { addLetter(game, e.key.toLowerCase()); redraw() }
})

// Fetch today's headlines. If the player hasn't started yet, swap the first puzzle for a news puzzle; otherwise it starts with the next one.
async function loadNews(doFetch?: typeof fetch) {
  try {
    stories = await fetchHeadlines(new Date(), 4500, doFetch)
    pool = shuffled(candidates(stories, VALID), rngFrom(`news|${dateKey}`))
    newsStatus = ''
    if (!pool.length) { newsStatus = 'No usable words in today’s headlines — playing with the built-in word list.'; stories = []; news.redraw(); return }
    if (!game.guesses.length && !game.cur.length && !game.hints) { game = puzzleFrom(pool[poolAt++ % pool.length]); redraw() }
    else news.redraw()
  } catch (e) {
    newsStatus = 'Couldn’t reach today’s headlines — playing with the built-in word list.'; stories = []; news.redraw()
    console.info('tilewise: headlines unavailable', e)
  }
}
if (useNews) void loadNews()

// exposed for the spec
;(window as unknown as Record<string, unknown>).__tilewise = {
  stage, backdrop, rules: { scoreWord, VALID, newGame }, onControl, facePanel, goBack, get faced() { return faced }, get game() { return game }, onAction, doPlay, newPuzzle, curWord: () => curWord(game), get story() { return story }, get stories() { return stories }, get pool() { return pool }, get newsStatus() { return newsStatus },
}
