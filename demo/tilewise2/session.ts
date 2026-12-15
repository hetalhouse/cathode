/**
 * The game session behind tilewise2: one game at a time, rounds that get harder, a running total, the plays log, and today's headlines.
 * (The same rules and bookkeeping tilewise.ts has, in a module of their own so the single-panel page does not depend on the multi-panel one.)
 */
import { VALID, addLetter, addTile, clear, hint, newGame, play, rngFrom, shuffleRack, shuffled, undo } from '../tilewise/game'
import type { Game, Guess } from '../tilewise/game'
import { candidates, fetchHeadlines, headlineHint } from '../tilewise/news'
import type { Candidate } from '../tilewise/news'
import type { RackAction } from '../tilewise/rack'

export interface LogLine { ts: number | string; level: 'info' | 'warn' | 'error' | 'success' | 'debug'; text: string }
export type RoundEnd = 'won' | 'lost'

export interface Session {
  readonly game: Game
  readonly entries: readonly LogLine[]
  readonly round: number
  /** points from finished rounds; the running total is banked + game.score */
  readonly banked: number
  readonly stories: readonly string[]
  readonly story: number
  readonly newsStatus: string
  /** a rack tile, or a rack button (PLAY / UNDO / CLEAR / SHUFFLE / HINT) */
  act(a: RackAction): void
  letter(ch: string): void
  undo(): void
  /** PLAY, or — when the round is over — the next puzzle */
  submit(): void
  newPuzzle(bank?: boolean): void
  /** round 1, an empty log, a zero total */
  restart(): void
  loadNews(doFetch?: typeof fetch): Promise<void>
}

export function createSession(q: URLSearchParams, onChange: () => void, onEnd: (e: RoundEnd) => void, onPlay: () => void = () => {}): Session {
  const decoys = Number(q.get('decoys') ?? 5)
  let seedSource = q.get('seed') ?? new Date().toISOString().slice(0, 10)
  const useNews = q.get('news') === '1' || (q.get('news') !== '0' && !q.has('seed'))
  const dateKey = new Date().toISOString().slice(0, 10)
  let stories: string[] = [], pool: Candidate[] = [], poolAt = 0, story = -1
  let newsStatus = useNews ? 'Loading today’s headlines…' : 'Headlines are off for this fixed puzzle (?seed= / ?news=0).'
  let round = 1, banked = 0, plays = 0
  let entries: LogLine[] = []

  function puzzleFrom(c: Candidate | undefined): Game {
    story = c ? c.story : -1
    const g = newGame(seedSource, decoys, c?.word, Math.max(0, round - 1))                   // level = round − 1
    if (c && stories[c.story] && g.level < 3) g.clue = headlineHint(stories[c.story], c.word) || g.clue   // the free hint IS the headline, blanked
    return g
  }
  let game = puzzleFrom(undefined)
  const log = (l: LogLine) => { entries = [...entries, l] }

  function newPuzzle(bank = true) {
    seedSource = `${Date.now()}-${Math.random()}`
    if (bank) banked += game.score
    round++; plays = 0
    game = puzzleFrom(pool.length ? pool[poolAt++ % pool.length] : undefined)
    log({ ts: '··', level: 'debug', text: `—— round ${round} ——` })
    onChange()
  }

  function submit() {
    if (game.over) { newPuzzle(); return }
    const gu: Guess | null = play(game, performance.now())
    if (gu) {
      plays++
      const probe = gu.pts === 0 && !VALID.has(gu.word)
      log({ ts: plays, level: game.won ? 'success' : game.over ? 'error' : probe ? 'warn' : 'info', text: `${gu.word.toUpperCase()}  ${probe ? 'probe  0' : '+' + gu.pts}   ${gu.res.map((r) => (r === 'hit' ? '■' : r === 'near' ? '◧' : '□')).join('')}` })
      if (game.over && story >= 0) log({ ts: plays, level: 'info', text: `${game.secret.toUpperCase()} — ${stories[story]}` })
      onPlay()
      if (game.over) onEnd(game.won ? 'won' : 'lost')
    }
    onChange()
  }

  const self: Session = {
    get game() { return game }, get entries() { return entries }, get round() { return round }, get banked() { return banked },
    get stories() { return stories }, get story() { return story }, get newsStatus() { return newsStatus },
    act(a) {
      if (a.type === 'tile') addTile(game, a.id)
      else if (a.name === 'play') return submit()
      else if (a.name === 'undo') undo(game)
      else if (a.name === 'clear') clear(game)
      else if (a.name === 'hint') {
        const h = hint(game)
        if (h) log({ ts: 'hint', level: 'warn', text: `HINT  letter ${h.pos + 1} is ${h.letter.toUpperCase()}   −${h.cost}` })
      } else shuffleRack(game)
      onChange()
    },
    letter(ch) { if (!game.over) { addLetter(game, ch); onChange() } },
    undo() { undo(game); onChange() },
    submit,
    newPuzzle,
    restart() { entries = []; round = 0; poolAt = 0; banked = 0; newPuzzle(false) },
    async loadNews(doFetch?: typeof fetch) {
      try {
        stories = await fetchHeadlines(new Date(), 4500, doFetch)
        pool = shuffled(candidates(stories, VALID), rngFrom(`news|${dateKey}`))
        newsStatus = ''
        if (!pool.length) { newsStatus = 'No usable words in today’s headlines — playing with the built-in word list.'; stories = [] }
        else if (!game.guesses.length && !game.cur.length && !game.hints) game = puzzleFrom(pool[poolAt++ % pool.length])
      } catch (e) {
        newsStatus = 'Couldn’t reach today’s headlines — playing with the built-in word list.'; stories = []
        console.info('tilewise2: headlines unavailable', e)
      }
      onChange()
    },
  }
  if (useNews) void self.loadNews()
  return self
}
