/**
 * Live games: who is watching what, and a server-sent event stream per viewer.
 *
 * A change to a game publishes its key ('leopardy:<id>'); every open stream for
 * that key re-reads the game *for its own viewer* (Babble hides the other
 * player's rack, Leopardy hides answers from players) and sends it.
 *
 * The bus is in memory, so all players of a game must reach the same server
 * process. That holds for janki's one Node process. Running several replicas
 * would need Postgres LISTEN/NOTIFY behind publish().
 */
import { EventEmitter } from 'node:events'

const KEY = Symbol.for('dunderjeep.bus')
const store = globalThis as unknown as Record<symbol, EventEmitter | undefined>
function bus(): EventEmitter {
  if (!store[KEY]) {
    const e = new EventEmitter()
    e.setMaxListeners(0)
    store[KEY] = e
  }
  return store[KEY]
}

export function publish(key: string) {
  bus().emit(key)
}

/**
 * An event stream that sends `read()` now and again after each publish of
 * `key`, until the viewer goes away. `read()` returning null ends the stream
 * (the game was deleted).
 */
export function liveStream(key: string, signal: AbortSignal, read: () => Promise<unknown>): Response {
  const enc = new TextEncoder()
  let close = () => {}
  const body = new ReadableStream<Uint8Array>({
    start(ctl) {
      let busy = false
      let again = false
      let done = false
      const send = (text: string) => {
        if (!done) ctl.enqueue(enc.encode(text))
      }
      const push = async () => {
        if (busy) { again = true; return }
        busy = true
        try {
          do {
            again = false
            const value = await read()
            if (value === null) { send('event: gone\ndata: {}\n\n'); close(); return }
            send(`data: ${JSON.stringify(value)}\n\n`)
          } while (again && !done)
        } catch (err) {
          console.error('[dunderjeep] live read', err)
        } finally {
          busy = false
        }
      }
      // Keeps proxies from closing a quiet connection.
      const beat = setInterval(() => send(': beat\n\n'), 25_000)
      close = () => {
        if (done) return
        done = true
        clearInterval(beat)
        bus().off(key, push)
        try { ctl.close() } catch { /* already closed */ }
      }
      bus().on(key, push)
      signal.addEventListener('abort', close)
      void push()
    },
    cancel() { close() },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
