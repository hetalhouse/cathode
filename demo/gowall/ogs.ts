/**
 * A tiny online-go.com client. The LIVE-GAME LIST comes over OGS's public Socket.IO endpoint (no login). A game's moves do NOT:
 * anonymous sockets get nothing back from `game/connect`, so boards poll the CORS-open REST record `/api/v1/games/<id>` (see fetchGame).
 * Protocol (Engine.IO v4 / Socket.IO v4 on a bare WebSocket): '0{…}' open -> send '40'; '2' ping -> send '3'; '42["event",payload]' event;
 * '42<id>["event",payload]' asks for an acknowledgement, answered by '43<id>[result]'.
 */
import type { GameData } from './go'

export interface GameRecord { id: number; ended: string | null; outcome?: string; gamedata: GameData }
/** one game's full record, moves included (works for games in progress) */
export async function fetchGame(id: number): Promise<GameRecord> {
  const r = await fetch(`https://online-go.com/api/v1/games/${id}`)
  if (!r.ok) throw new Error(`game ${id}: HTTP ${r.status}`)
  return r.json()
}

export interface ListedGame {
  id: number; width: number; height: number; move_number: number; phase: string
  black: { username: string; rank: number }; white: { username: string; rank: number }
  player_to_move: number; paused?: boolean
}

export class OGS {
  private ws: WebSocket | null = null
  private ack = 0
  private acks = new Map<number, (v: unknown) => void>()
  private handlers = new Map<string, ((p: any) => void)[]>()
  private queue: string[] = []
  private ready = false
  private closed = false
  onStatus: (s: 'connecting' | 'open' | 'closed') => void = () => {}
  /** called each time the socket (re)opens, after the handshake — re-join games here */
  onOpen: () => void = () => {}

  constructor(private url = 'wss://online-go.com/socket.io/?EIO=4&transport=websocket') {}

  connect() {
    this.closed = false; this.onStatus('connecting')
    const ws = this.ws = new WebSocket(this.url)
    ws.onmessage = (e) => {
      const d = String(e.data)
      if (d === '2') { ws.send('3'); return }
      if (d[0] === '0') { ws.send('40'); return }
      if (d.startsWith('40')) { this.ready = true; this.onStatus('open'); this.queue.splice(0).forEach((m) => ws.send(m)); this.onOpen(); return }
      const m = /^4([23])(\d*)(\[.*)$/s.exec(d); if (!m) return
      let arr: any[]; try { arr = JSON.parse(m[3]) } catch { return }
      if (m[1] === '3') { const cb = this.acks.get(+m[2]); if (cb) { this.acks.delete(+m[2]); cb(arr[0]) } }
      else (this.handlers.get(arr[0]) ?? []).forEach((h) => h(arr[1]))
    }
    ws.onclose = () => { this.ready = false; this.onStatus('closed'); if (!this.closed) setTimeout(() => this.connect(), 3000) }
    ws.onerror = () => { try { ws.close() } catch { /* already closing */ } }
  }
  close() { this.closed = true; this.ws?.close() }

  private send(s: string) { if (this.ready && this.ws?.readyState === 1) this.ws.send(s); else this.queue.push(s) }
  on(event: string, fn: (p: any) => void) { this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn]) }
  off(event: string) { this.handlers.delete(event) }
  emit(event: string, payload: unknown) { this.send(`42${JSON.stringify([event, payload])}`) }
  request<T>(event: string, payload: unknown, ms = 8000): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++this.ack, t = setTimeout(() => { this.acks.delete(id); reject(new Error(`${event} timed out`)) }, ms)
      this.acks.set(id, (v) => { clearTimeout(t); resolve(v as T) })
      this.send(`42${id}${JSON.stringify([event, payload])}`)
    })
  }

  /** the strongest live games right now */
  async liveGames(limit = 12): Promise<ListedGame[]> {
    const r = await this.request<{ results: ListedGame[] }>('gamelist/query', {
      list: 'live', sort_by: 'rank', from: 0, limit, channel: '',
      where: { hide_ranked: false, hide_unranked: false, hide_19x19: false, hide_13x13: false, hide_9x9: false },
    })
    return (r.results ?? []).filter((g) => g.phase === 'play' && !g.paused && g.width === g.height)
  }
}
