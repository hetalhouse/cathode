/**
 * Tilewise rules — pure, no DOM, no cathode. A hidden 5-letter word sits in a rack of Scrabble tiles
 * (its 5 letters + decoys). Build a real word from the rack, get Wordle feedback, score Scrabble points.
 * Tiles are tracked by a fixed `id` (never by rack position) so shuffling can't change a placed tile.
 */
import { VALID_STR, ANSWERS_STR } from './words'
import { CLUES } from './clues'

export const ANSWERS = ANSWERS_STR.split(' ')
export const VALID = new Set(VALID_STR.split(' '))
ANSWERS.forEach((w) => VALID.add(w))

export const PTS: Record<string, number> = { a:1,b:3,c:3,d:2,e:1,f:4,g:2,h:4,i:1,j:8,k:5,l:1,m:3,n:1,o:1,p:3,q:10,r:1,s:1,t:1,u:1,v:4,w:4,x:8,y:4,z:10 }
const BAG = 'aaaaaaaaabbccddddeeeeeeeeeeeeffgggghhiiiiiiiiijkllllmmnnnnnnooooooooppqrrrrrrssssttttttuuuuvvwwxyyz'
export const MAX_PLAYS = 6

export type Res = 'hit' | 'near' | 'miss'
export type Premium = 'DL' | 'TL' | 'DW' | null
export interface Tile { id: number; ch: string }
export interface Guess { word: string; res: Res[]; pts: number; at: number }
export interface Game {
  secret: string; rack: Tile[]
  /** premium squares, one row of five per play (6 rows): scattered at random across the whole board, so each row differs */
  pm: Premium[][]
  guesses: Guess[]; cur: number[]
  score: number; over: boolean; won: boolean
  message: string; tone: '' | 'good' | 'bad'
  /** hints taken (letter reveals, paid); `clue` is the free hint the puzzle starts with */
  hints: number; clue: string | null; reveals: number[]
}

export function rngFrom(str: string): () => number {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19) }
  let a = h >>> 0
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function shuffled<T>(arr: T[], r: () => number): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** `forcedSecret`: use this 5-letter word (e.g. one taken from today's headlines) instead of drawing from the built-in list */
/** Every square draws its own premium (about 4 in 10 get one); at most one DW per row, since two would quadruple a word. */
export function premiumBoard(r: () => number): Premium[][] {
  return Array.from({ length: MAX_PLAYS }, () => {
    let dw = false
    return Array.from({ length: 5 }, (): Premium => {
      const x = r()
      if (x < 0.60) return null
      if (x < 0.82) return 'DL'
      if (x < 0.93) return 'TL'
      if (dw) return 'DL'
      dw = true; return 'DW'
    })
  })
}

export function newGame(seed: string, decoys = 5, forcedSecret?: string): Game {
  const r = rngFrom(seed + '|' + decoys)
  const drawn = ANSWERS[Math.floor(r() * ANSWERS.length)]
  const secret = forcedSecret && /^[a-z]{5}$/.test(forcedSecret) ? forcedSecret : drawn
  const extra: string[] = []
  while (extra.length < decoys) extra.push(BAG[Math.floor(r() * BAG.length)])
  const rack = shuffled([...secret, ...extra], r).map((ch, id) => ({ id, ch }))
  const pm = premiumBoard(r)
  return { secret, rack, pm, guesses: [], cur: [], score: 0, over: false, won: false, message: 'Free hint below. Spell any 5-letter word from the rack.', tone: '', hints: 0, clue: clueFor(secret), reveals: [] }
}

export const tileById = (g: Game, id: number) => g.rack.find((t) => t.id === id)!
export const curWord = (g: Game) => g.cur.map((id) => tileById(g, id).ch).join('')

export function evaluate(guess: string, secret: string): Res[] {
  const res: Res[] = Array(5).fill('miss'); const left: Record<string, number> = {}
  for (let i = 0; i < 5; i++) { if (guess[i] === secret[i]) res[i] = 'hit'; else left[secret[i]] = (left[secret[i]] || 0) + 1 }
  for (let i = 0; i < 5; i++) if (res[i] !== 'hit' && left[guess[i]] > 0) { res[i] = 'near'; left[guess[i]]-- }
  return res
}

export function scoreWord(w: string, pm: Premium[]): number {
  let sum = 0, dw = false
  for (let i = 0; i < 5; i++) {
    let v = PTS[w[i]]
    if (pm[i] === 'DL') v *= 2
    if (pm[i] === 'TL') v *= 3
    if (pm[i] === 'DW') dw = true
    sum += v
  }
  return dw ? sum * 2 : sum
}

/** per letter: best result seen; 'miss' only when the letter is certainly not in the secret */
export function letterStatus(g: Game): Record<string, Res> {
  const st: Record<string, Res> = {}; const rank = { miss: 0, near: 1, hit: 2 }
  for (const gu of g.guesses) for (let i = 0; i < 5; i++) {
    const c = gu.word[i], r = gu.res[i]
    if (r === 'miss') { if (!g.secret.includes(c) && !(c in st)) st[c] = 'miss' }
    else if (!(c in st) || rank[r] > rank[st[c]]) st[c] = r
  }
  return st
}

export function addTile(g: Game, id: number) {
  if (g.over || g.cur.length >= 5 || g.cur.includes(id)) return
  g.cur.push(id); g.message = ''; g.tone = ''
}
export function addLetter(g: Game, ch: string) {
  const t = g.rack.find((t) => t.ch === ch && !g.cur.includes(t.id)); if (t) addTile(g, t.id)
}
export function undo(g: Game) { g.cur.pop(); g.message = ''; g.tone = '' }
export function clear(g: Game) { g.cur = []; g.message = ''; g.tone = '' }
export function shuffleRack(g: Game) { g.rack = shuffled(g.rack, Math.random) }

/** play the current word; returns the Guess, or null (and sets a message) when it can't be played */
export function play(g: Game, now: number): Guess | null {
  if (g.over || g.cur.length !== 5) return null
  const w = curWord(g)
  if (!VALID.has(w)) { g.message = `${w.toUpperCase()} is not in the word list.`; g.tone = 'bad'; return null }
  const gu: Guess = { word: w, res: evaluate(w, g.secret), pts: scoreWord(w, g.pm[g.guesses.length]), at: now }
  g.guesses.push(gu); g.score += gu.pts; g.cur = []
  const left = MAX_PLAYS - g.guesses.length
  if (w === g.secret) {
    const bonus = 30 * left; g.score += bonus; g.over = g.won = true; g.tone = 'good'
    g.message = `Solved! ${gu.pts}${bonus ? ` + ${bonus} for plays to spare` : ''}.`
  } else if (left === 0) { g.over = true; g.tone = 'bad'; g.message = `Out of plays. It was ${g.secret.toUpperCase()}.` }
  else { g.message = `${w.toUpperCase()} scores ${gu.pts}. ${left} play${left > 1 ? 's' : ''} left.`; g.tone = '' }
  return gu
}

/** the written clue every puzzle starts with, free; words without one (e.g. from a headline) get their first letter */
export const clueFor = (word: string) => CLUES[word] ?? `It starts with ${word[0].toUpperCase()}.`

export const MAX_HINTS = 2
export const REVEAL_COST = 20
export const hintCost = () => REVEAL_COST

/** The puzzle STARTS with a free written clue. HINT then reveals one letter of the secret in its spot (-20 each, up to two). Score never goes below 0. */
export function hint(g: Game): boolean {
  if (g.over) return false
  if (g.hints >= MAX_HINTS) { g.message = 'No more hints for this puzzle.'; g.tone = 'bad'; return false }
  const cost = hintCost()
  const open = [0, 1, 2, 3, 4].filter((i) => !g.reveals.includes(i))
  const i = open[Math.floor(Math.random() * open.length)]; g.reveals.push(i)
  g.message = `Letter ${i + 1} is ${g.secret[i].toUpperCase()} (-${cost} points).`
  g.hints++; g.score = Math.max(0, g.score - cost); g.tone = ''
  return true
}
