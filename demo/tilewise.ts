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
import { ANSWERS, VALID, difficulty, scoreWord, addLetter, addTile, clear, curWord, hint, newGame, play, rngFrom, shuffleRack, shuffled, undo } from './tilewise/game'
import type { Game } from './tilewise/game'
import { boardContent } from './tilewise/board'
import { BOARD_H } from './tilewise/board'
import { BG, createBackdrop } from './tilewise/backdrop'
import { HELP_H, helpContent } from './tilewise/help'
import { NEWS_H, newsContent } from './tilewise/newsPanel'
import { candidates, fetchHeadlines, headlineHint } from './tilewise/news'
import type { Candidate } from './tilewise/news'
import { RACK_W, rackContent } from './tilewise/rack'
import { SCORE_H, scoreContent } from './tilewise/scorePanel'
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
let round = 1                                       // the level of a puzzle is round − 1 (rounds get harder)
function puzzleFrom(c: Candidate | undefined) {
  story = c ? c.story : -1
  const g = newGame(seedSource, decoys, c?.word, Math.max(0, round - 1))      // each round is harder: level = round − 1
  // a headline puzzle's free hint is the headline itself, word blanked: it maps to the story, where a dictionary clue could mean another sense of the word
  if (c && stories[c.story] && g.level < 3) g.clue = headlineHint(stories[c.story], c.word) || g.clue      // later rounds shrink the free hint (see difficulty())
  return g
}
let game: Game = puzzleFrom(undefined)
let entries: LogEntry[] = []
let plays = 0
let banked = 0                                      // points from finished rounds (the menu shows this + the round in progress)
const WIN_MS = Number(q.get('winms') ?? 3600)      // how long the win warp plays before the next puzzle starts

const board = boardContent(() => game)
const scorePanel = scoreContent(() => ({ score: game.score, total: banked + game.score, round, play: game.guesses.length + (game.over ? 0 : 1), maxPlays: game.maxPlays, hints: game.hints, maxHints: game.maxHints, hintCost: game.hintCost, rackSize: game.rack.length, over: game.over, won: game.won }))
const rack = rackContent(() => game, onAction)
const help = helpContent(() => startPlaying())
const news = newsContent(() => ({ stories, story, secret: game.secret, over: game.over, won: game.won, status: newsStatus }))
// the log's own palette, registered as a theme so it matches the rest (violet panel, pink accent)
LOG_THEME_COLORS.synthwave = {
  bg: '#120826', text: '#f2e9ff', border: '#4a2b86', accent: '#ff5ccb', rowAlt: 'rgba(255,92,203,0.05)',
  levelInfo: '#b79bff', levelWarn: '#f5b83d', levelError: '#ff8fb0', levelDebug: '#7d6aa8', levelSuccess: '#7dffc4', timestamp: '#8c78c0',
}
const log = logContent({ width: RACK_W, height: 300, entries, theme: 'synthwave' as 'phosphor', formatTs: (ts) => (typeof ts === 'number' ? `#${ts}` : String(ts)) })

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
// the score strip sits right above the board, so the score is always in the Play View
stage.addPanel({ id: 'score', title: 'Score', content: scorePanel, position: [0, boardTop + 28 / 360 + 0.08 + SCORE_H / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'board', title: 'Tilewise', content: board, position: [0, BOARD_Y, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'help', title: 'How to win', content: help, position: [-COL, boardTop - HELP_H / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'rack', title: 'Rack', content: rack, position: [0, BOARD_Y - BOARD_H / 720 - 0.1 - rack.height / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'log', title: 'Plays', content: log, position: [COL, boardTop - 300 / 720, 0], look, border: FRAME, controls: ['maximize'] })
stage.addPanel({ id: 'news', title: 'In the news', content: news, position: [COL, boardTop - 300 / 360 - 0.1 - NEWS_H / 720, 0], look, border: FRAME, controls: ['maximize'] })

// Panels are pinned on a phone / any touch-first screen: a finger sliding over a title bar must not shove a panel out of place (zoom, □ and the menu still work).
// A desktop mouse can still drag them. Follows the screen live (rotating a device, resizing a window).
const lockQuery = matchMedia('(max-width: 720px), (pointer: coarse)')
const lockPanels = () => stage.panels.forEach((p) => { p.movable = !lockQuery.matches })
lockPanels(); lockQuery.addEventListener('change', lockPanels)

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
const framePlay = () => { faced = null; const p = stage.framePose(['score', 'board', 'rack'], { margin: 0.14 }); if (p) void stage.flyTo(p, 700) }
const frameAll = () => { faced = null; const p = stage.framePose(undefined, { margin: 0.1 }); if (p) void stage.flyTo(p, 900) }
const skip = q.get('skip') === '1'
function startPlaying() { framePlay() }      // the rules stay on the wall, just out of frame; Esc pulls back to see them again
if (skip) startPlaying()
else { const pose = stage.facingPose('help', { margin: 0.1 }); if (pose) void stage.flyTo(pose, 700) }   // open on the rules; START flies to the game

const scoreNow = document.getElementById('score-now')!, scoreMeta = document.getElementById('score-meta')!
function updateScore() {
  scoreNow.textContent = String(game.score)
  scoreMeta.textContent = `Total ${banked + game.score} · Round ${round} · Play ${Math.min(game.guesses.length + (game.over ? 0 : 1), game.maxPlays)} of ${game.maxPlays}`
  scorePanel.redraw()
}
function redraw() { board.redraw(); rack.redraw(); news.redraw(); updateScore() }

function doPlay() {
  if (game.over) { newPuzzle(); return }
  const gu = play(game, performance.now())
  if (gu) {
    plays++
    const probe = gu.pts === 0 && !VALID.has(gu.word)
    entries = [...entries, { ts: plays, level: game.won ? 'success' : game.over ? 'error' : probe ? 'warn' : 'info', text: `${gu.word.toUpperCase()}  ${probe ? 'probe  0' : '+' + gu.pts}   ${gu.res.map((r) => (r === 'hit' ? '■' : r === 'near' ? '◧' : '□')).join('')}` }]
    log.update({ entries })
    backdrop.pulse()
    // a win: fly forward through the stars while the result is on screen, then settle. Desktop rolls into the next puzzle by itself; a phone flies to the Plays + In the news panels (which headline was it?) and offers Play again
    if (game.won) {
      const won = game; backdrop.warp(true)
      setTimeout(() => { backdrop.warp(false); if (game !== won) return; if (onPhone()) showResults(); else newPuzzle() }, WIN_MS)
    }
    if (game.over && story >= 0) {
      entries = [...entries, { ts: plays, level: 'info', text: `${game.secret.toUpperCase()} — ${stories[story]}` }]
      log.update({ entries })
    }
    if (game.over && !game.won) { const lost = game; setTimeout(() => { if (game === lost) framePlay() }, 1400) }   // a loss: back to Play View, the answer stays up until NEW
  }
  redraw()
}
const playAgain = document.getElementById('play-again') as HTMLButtonElement
const onPhone = () => matchMedia('(max-width: 720px)').matches
/** phone, after a win: look at the Plays log and the headline the word came from, with a Play again button */
function showResults() {
  faced = null; const p = stage.framePose(['log', 'news'], { margin: 0.12 }); if (p) void stage.flyTo(p, 900)
  playAgain.hidden = false
}
playAgain.addEventListener('click', () => newPuzzle())

/** `bank` = keep the finished round's points in the running total (false when restarting from zero) */
function newPuzzle(bank = true) {
  playAgain.hidden = true
  seedSource = `${Date.now()}-${Math.random()}`
  if (bank) banked += game.score
  round++; plays = 0
  game = puzzleFrom(pool.length ? pool[poolAt++ % pool.length] : undefined)
  entries = [...entries, { ts: '··', level: 'debug', text: `—— round ${round} ——` }]; log.update({ entries })     // the log keeps earlier rounds (and the headline reveal)
  backdrop.warp(false); redraw(); framePlay()
}
function onAction(a: RackAction) {
  if (a.type === 'tile') addTile(game, a.id)
  else if (a.name === 'play') return doPlay()
  else if (a.name === 'undo') undo(game)
  else if (a.name === 'clear') clear(game)
  else if (a.name === 'hint') {
    const h = hint(game)
    if (h) { entries = [...entries, { ts: 'hint', level: 'warn', text: `HINT  letter ${h.pos + 1} is ${h.letter.toUpperCase()}   −${h.cost}` }]; log.update({ entries }) }
  }
  else shuffleRack(game)
  redraw()
}


// ── the menu (top right): Play view · Whole wall · Rules · New puzzle · Restart game ─────────────────────
const menuBtn = document.getElementById('menu-btn') as HTMLButtonElement
const menuList = document.getElementById('menu-list') as HTMLElement
const menuItems = () => [...menuList.querySelectorAll<HTMLButtonElement>('button')]
function setMenu(open: boolean, focusBack = false) {
  menuList.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open))
  if (open) menuItems()[0]?.focus(); else if (focusBack) menuBtn.focus()
}
function showRules() { faced = null; const p = stage.facingPose('help', { margin: 0.1 }); if (p) void stage.flyTo(p, 800) }
/** a clean slate: round 1, an empty plays log, and (with headlines) the day's first puzzle word again */
function restartGame() { entries = []; round = 0; poolAt = 0; banked = 0; newPuzzle(false) }
function showPanel(id: string) { faced = null; const p = stage.facingPose(id, { margin: 0.08 }); if (p) void stage.flyTo(p, 800) }
const MENU: Record<string, () => void> = { play: framePlay, wall: frameAll, rules: showRules, plays: () => showPanel('log'), score: () => showPanel('score'), news: () => showPanel('news'), new: () => newPuzzle(), restart: restartGame }
menuBtn.addEventListener('click', () => setMenu(menuList.hidden))
menuList.addEventListener('click', (e) => {
  const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act
  if (act) { setMenu(false, true); MENU[act]?.() }
})
document.addEventListener('pointerdown', (e) => { if (!menuList.hidden && !(e.target as Element).closest('#menu')) setMenu(false) }, true)

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  // keys that land on the menu belong to the menu (Enter on an item must not also play the word); Esc closes it, arrows move through it
  if ((e.target as Element | null)?.closest?.('#menu')) {
    if (e.key === 'Escape') { setMenu(false, true); e.preventDefault() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = menuItems(), i = items.indexOf(document.activeElement as HTMLButtonElement); e.preventDefault()
      if (!menuList.hidden) items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
      return
    }
    // with the menu CLOSED (focus is still on its button after Esc / a pick) typing and Backspace belong to the game; Enter / Space / Tab stay with the button
    if (!(menuList.hidden && (/^[a-z]$/i.test(e.key) || e.key === 'Backspace'))) return
  }
  if (e.key === 'Escape' && !menuList.hidden) { setMenu(false); return }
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
  stage, backdrop, menu: MENU, get banked() { return banked }, get entries() { return entries }, get round() { return round }, get warping() { return (backdrop as unknown as { warping?: boolean }).warping }, rules: { scoreWord, VALID, newGame, headlineHint, answers: ANSWERS, difficulty }, onControl, facePanel, goBack, get faced() { return faced }, get game() { return game }, onAction, doPlay, newPuzzle, curWord: () => curWord(game), get story() { return story }, get stories() { return stories }, get pool() { return pool }, get newsStatus() { return newsStatus },
}
