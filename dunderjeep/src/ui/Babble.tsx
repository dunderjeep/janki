'use client'
/**
 * Babble: a two-player word game. /babble lists your games, /babble/new deals
 * one, /babble/<id> plays it. Whoever opens a game's link while its second
 * seat is free takes it, signed in or not. The board follows the server live.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import CelebrationOverlay from './CelebrationOverlay'
import BabbleTileBuddy from './BabbleTileBuddy'
import { useSoftSounds } from './useSoftSounds'
import { Board, BabbleWordmark, Rack } from './BabbleBits'
import { api, useLive } from './client'
import { rowsToMatrix, scoreMove, type Placement } from '../babble/logic'
import type { BabbleSummary, BabbleView } from '../babble/store'

type DragEv = React.DragEvent<HTMLElement>

function shuffle<T>(a: T[]): T[] {
  const arr = a.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** /babble/new: deals a game and goes to it. */
export function BabbleNew() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const once = useRef(false)
  useEffect(() => {
    if (once.current) return
    once.current = true
    api<{ id: string }>('babble', { body: {} })
      .then(({ id }) => router.replace(`/babble/${id}`))
      .catch((e) => setError(e.message))
  }, [router])
  return <div className="dj" style={{ padding: 24 }}>{error ? `Could not deal a game: ${error}` : 'Setting up your game…'}</div>
}

/** /babble: your games. */
export function BabbleLobby() {
  return (
    <div className="dj" style={{ maxWidth: 960, margin: '24px auto', padding: '0 16px' }}>
      <header style={{ marginBottom: 28 }}>
        <h1 style={{ margin: '0 0 10px' }} aria-label="Babble"><BabbleWordmark aria-hidden="true" /></h1>
        <p style={{ margin: 0, fontSize: 15, opacity: 0.85 }}>
          Choose one of your current games below or <Link href="/babble/new">deal a fresh board</Link> and send its link to a friend.
        </p>
      </header>
      <MyBabbleGames title="My Babble games" />
      <div style={{ marginTop: 32, border: '1px dashed #c5cae9', borderRadius: 12, padding: 16, background: '#f9f7ff' }}>
        <div style={{ fontSize: 14, lineHeight: 1.6, color: '#303f9f' }}>
          Tip: the first person to open a game’s link takes the second seat, account or not. Games played without an account are kept in this browser’s cookie.
        </div>
      </div>
    </div>
  )
}

/** /babble/<id>. */
export function BabbleGame({ gameId }: { gameId: string }) {
  const { data: game, gone, error: liveError } = useLive<BabbleView>(`babble/${gameId}/live`)
  const [status, setStatus] = useState<string | null>(null)
  const [placements, setPlacements] = useState<Placement[]>([])
  const [msg, setMsg] = useState('')
  const [rackOrder, setRackOrder] = useState<number[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [celebration, setCelebration] = useState<{ message: string; subtext?: string } | null>(null)
  const lastWinKey = useRef<string | null>(null)
  const triedJoin = useRef(false)
  const chatEnd = useRef<HTMLDivElement | null>(null)
  const [viewportWidth, setViewportWidth] = useState(1440)
  const [shareUrl, setShareUrl] = useState('')
  useEffect(() => setShareUrl(window.location.href), [gameId])
  const { playTilePlace, playTileLift, playShuffle, playConfirm, playSoftError } = useSoftSounds()

  // Take the free seat on first sight of a game you're not in.
  useEffect(() => {
    if (!game || game.me !== 'spectator' || game.guestUid || triedJoin.current) return
    triedJoin.current = true
    api<{ joined: boolean }>(`babble/${gameId}/join`, { body: {} }).catch((e) => setStatus(`Join failed: ${e.message}`))
  }, [game, gameId])

  useEffect(() => {
    if (!game || game.status !== 'finished' || lastWinKey.current === game.id) return
    lastWinKey.current = game.id
    const isMe = !!game.winnerUid && game.winnerUid === game.you
    const label = game.winnerUid === game.hostUid ? 'Host' : 'Guest'
    const scoreless = game.scorelessTurns >= 6
    setCelebration({
      message: !game.winnerUid ? 'A draw!' : isMe ? 'You won Babble!' : `${label} wins!`,
      subtext: scoreless ? 'Decided after six scoreless turns.' : isMe ? 'All tiles cleared 🎉' : 'Better luck next time.',
    })
  }, [game])

  const myRack = useMemo(() => game?.myRack ?? [], [game?.myRack])
  // A new rack from the server keeps the order you arranged where it can.
  useEffect(() => {
    setRackOrder((prev) => {
      const base = prev.filter((i) => i < myRack.length)
      for (let i = 0; i < myRack.length; i++) if (!base.includes(i)) base.push(i)
      return base
    })
  }, [myRack])

  useEffect(() => {
    const handle = () => setViewportWidth(window.innerWidth)
    handle()
    window.addEventListener('resize', handle)
    return () => window.removeEventListener('resize', handle)
  }, [])
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest' }) }, [game?.chat.length])

  const isMyTurn = !!game && game.status !== 'finished' && game.currentTurnUid === game.you
  const cellSize = viewportWidth >= 1500 ? 36 : viewportWidth >= 1200 ? 32 : viewportWidth >= 960 ? 28 : viewportWidth >= 520 ? 24 : 20
  const narrow = viewportWidth < 960

  const [buddyMood, setBuddyMood] = useState<'idle' | 'waiting' | 'dance'>('idle')
  const danceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const baseMood = isMyTurn ? 'idle' : 'waiting'
  useEffect(() => { if (!danceTimer.current) setBuddyMood(baseMood) }, [baseMood])
  const dance = useCallback(() => {
    if (danceTimer.current) clearTimeout(danceTimer.current)
    setBuddyMood('dance')
    danceTimer.current = setTimeout(() => { danceTimer.current = null; setBuddyMood(baseMood) }, 2400)
  }, [baseMood])

  const displayedTiles = rackOrder.map((i) => myRack[i]).filter((ch) => ch != null)
  const used = new Set(placements.map((p) => p.rackIndex))
  const isUsed = (displayIdx: number) => used.has(rackOrder[displayIdx])

  const moveRackIndexTo = (rackIndex: number, pos: number) => setRackOrder((ord) => {
    const old = ord.indexOf(rackIndex)
    if (old === -1) return ord
    const next = ord.slice()
    next.splice(old, 1)
    next.splice(Math.max(0, Math.min(pos, next.length)), 0, rackIndex)
    return next
  })

  const placeAt = (r: number, c: number, displayIndex: number) => {
    if (!isMyTurn || !game) return
    if (rowsToMatrix(game.boardRows)[r][c] !== '.') return
    const rackIndex = rackOrder[displayIndex]
    if (rackIndex == null || used.has(rackIndex) || placements.some((p) => p.r === r && p.c === c)) return
    setPlacements((prev) => [...prev, { r, c, rackIndex, letter: myRack[rackIndex] }])
    setSelected(null)
    playTilePlace()
  }
  const unplaceAt = (r: number, c: number) => {
    if (!placements.some((p) => p.r === r && p.c === c)) return
    setPlacements((prev) => prev.filter((p) => !(p.r === r && p.c === c)))
    playTileLift()
  }

  const onCellDrop = (r: number, c: number, e: DragEv) => {
    if (e.dataTransfer.getData('text/babble-type') !== 'rack') return
    const i = parseInt(e.dataTransfer.getData('text/babble-display-index') || '-1', 10)
    if (i >= 0) placeAt(r, c, i)
  }
  const onRackDropAt = (pos: number, e: DragEv) => {
    const type = e.dataTransfer.getData('text/babble-type')
    if (type === 'rack') {
      const rackIndex = rackOrder[parseInt(e.dataTransfer.getData('text/babble-display-index') || '-1', 10)]
      if (rackIndex != null) moveRackIndexTo(rackIndex, pos)
    } else if (type === 'placement') {
      const rackIndex = parseInt(e.dataTransfer.getData('text/babble-rack-index') || '-1', 10)
      const r = parseInt(e.dataTransfer.getData('text/babble-r') || '-1', 10)
      const c = parseInt(e.dataTransfer.getData('text/babble-c') || '-1', 10)
      if (rackIndex >= 0) {
        unplaceAt(r, c)
        moveRackIndexTo(rackIndex, pos)
      }
    }
  }

  // What the move on the board would score, before it is sent.
  const preview = useMemo(() => (game && placements.length ? scoreMove(rowsToMatrix(game.boardRows), placements) : null), [game, placements])

  const commit = async () => {
    if (!game || !isMyTurn || placements.length === 0) return
    if (preview && !preview.ok) { setStatus(preview.reason); playSoftError(); return }
    try {
      const res = await api<{ score: number; bingo: boolean; finished: boolean; winnerUid: string | null }>(`babble/${game.id}/move`, {
        body: { placements: placements.map(({ r, c, rackIndex }) => ({ r, c, rackIndex })) },
      })
      setPlacements([])
      setRackOrder([])
      setStatus(res.finished ? (res.winnerUid === game.you ? 'Game finished. You win!' : 'Game finished.') : `+${res.score} points`)
      playConfirm()
      dance()
      if (res.bingo) setCelebration({ message: 'Bingo!', subtext: 'All 7 tiles played 💥' })
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
      playSoftError()
    }
  }

  const pass = async () => {
    if (!game || !isMyTurn) return
    try {
      const res = await api<{ finished: boolean }>(`babble/${game.id}/pass`, { body: {} })
      setPlacements([])
      if (res.finished) setStatus('Game ended after six scoreless turns.')
      playTileLift()
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
      playSoftError()
    }
  }

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!game || !msg.trim()) return
    try { await api(`babble/${game.id}/chat`, { body: { text: msg } }); setMsg('') } catch (err) { setStatus(err instanceof Error ? err.message : String(err)) }
  }

  const highlight = useMemo(() => {
    if (placements.length === 0) return null
    if (new Set(placements.map((p) => p.r)).size === 1) return { row: placements[0].r }
    if (new Set(placements.map((p) => p.c)).size === 1) return { col: placements[0].c }
    return null
  }, [placements])

  if (gone) return <div className="dj" style={{ padding: 24 }}>This game was deleted. <Link href="/babble">Back to your games</Link></div>
  if (!game) return <div className="dj" style={{ padding: 24 }}>{liveError ?? 'Loading…'}</div>

  const me = game.me
  const theirs = me === 'host' ? 'guest' : 'host'
  return (
    <div className="dj" style={{ maxWidth: 1100, margin: '24px auto', padding: '0 16px' }}>
      {celebration && <CelebrationOverlay message={celebration.message} subtext={celebration.subtext} onClose={() => setCelebration(null)} />}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <h1 style={{ margin: 0 }} aria-label="Babble"><Link href="/babble"><BabbleWordmark aria-hidden="true" size={narrow ? 30 : 44} /></Link></h1>
        <div style={{
          fontSize: 14, background: 'linear-gradient(120deg, rgba(148,187,233,0.18), rgba(238,174,202,0.18))',
          border: '1px solid rgba(148,187,233,0.4)', borderRadius: 12, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, maxWidth: '100%',
        }}>
          <div style={{ textTransform: 'uppercase', letterSpacing: 1, fontSize: 11, opacity: 0.8 }}>Invite a friend</div>
          <div style={{ fontSize: 13, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <code style={{ background: '#fff', padding: '2px 4px', borderRadius: 6, wordBreak: 'break-all' }}>{shareUrl}</code>
            <button onClick={() => navigator.clipboard?.writeText(shareUrl)}>Copy</button>
          </div>
        </div>
      </header>

      {me === 'spectator' && game.guestUid && <div className="dj-note">This game already has two players; you are watching.</div>}
      {me === 'host' && !game.guestUid && <div className="dj-note">Waiting for someone to open the link. You can make the first move now.</div>}
      {status && <div className="dj-note" style={{ background: '#eef9ee', borderColor: '#8bc34a' }}>{status}</div>}
      {liveError && <div className="dj-note">{liveError}</div>}
      {game.status === 'finished' && (
        <div className="dj-note" style={{ borderColor: '#ffb74d', background: '#fff3e0' }}>
          <strong>Game finished.</strong>{' '}
          {game.winnerUid ? (game.winnerUid === game.you ? 'You win!' : game.winnerUid === game.hostUid ? 'Host wins.' : 'Guest wins.') : 'A draw.'}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(520px,1fr) 340px', gap: 20 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{
            padding: narrow ? '12px' : '48px 32px 32px', borderRadius: narrow ? 16 : 36, backgroundColor: '#114329',
            backgroundImage: 'radial-gradient(circle at 25% 20%, rgba(255,255,255,0.08), transparent 55%), radial-gradient(circle at 70% 30%, rgba(255,255,255,0.05), transparent 60%), linear-gradient(145deg, #0f3a25, #1a5a36)',
            boxShadow: '0 40px 70px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08)', overflow: 'hidden',
          }}>
            <div style={{
              borderRadius: narrow ? 12 : 28, padding: narrow ? 6 : '18px 18px 28px', background: 'linear-gradient(180deg, rgba(255,255,255,0.18), rgba(255,255,255,0.04))',
              boxShadow: 'inset 0 6px 24px rgba(0,0,0,0.45)', display: 'flex', justifyContent: 'center', overflowX: 'auto',
            }}>
              <Board boardRows={game.boardRows} placements={placements} highlight={highlight} undoPlacement={unplaceAt} cellSize={cellSize}
                onCellDragOver={(e, allow) => { if (allow) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
                onCellDrop={onCellDrop}
                onCellClick={(r, c) => { if (selected != null) placeAt(r, c, selected) }} />
            </div>
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button disabled={!isMyTurn || placements.length === 0} onClick={commit}>
              Commit move{preview?.ok ? ` (+${preview.score})` : ''}
            </button>
            <button disabled={placements.length === 0} onClick={() => { setPlacements([]); playTileLift() }}>Clear</button>
            <button disabled={!isMyTurn} onClick={pass}>Pass</button>
            <span style={{ marginLeft: 12, fontSize: 13, opacity: 0.8 }}>
              {me === 'spectator' ? '' : isMyTurn ? 'Your turn' : game.status === 'finished' ? '' : 'Waiting for opponent…'}
            </span>
          </div>
          {preview && !preview.ok && <div style={{ marginTop: 6, fontSize: 13, color: '#b3261e' }}>{preview.reason}</div>}
        </div>

        <div>
          {me !== 'spectator' && (
            <>
              <h3>Rack</h3>
              <Rack tiles={displayedTiles} isUsedDisplayIndex={isUsed} selected={selected}
                onSelect={(i) => setSelected((s) => (s === i ? null : i))}
                onDragStartTile={(e, i) => { e.dataTransfer.setData('text/babble-type', 'rack'); e.dataTransfer.setData('text/babble-display-index', String(i)); e.dataTransfer.effectAllowed = 'move' }}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                onDropAt={onRackDropAt}
                onShuffle={() => { setRackOrder((o) => shuffle(o)); playShuffle() }} />
            </>
          )}
          <div style={{ marginTop: 12, fontSize: 13, opacity: 0.8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fdf3e8', padding: '6px 10px', borderRadius: 12, border: '1px solid #f0d9b5' }}>
              Opponent tiles: <strong>{game.theirRackCount}</strong> • Bag: <strong>{game.bagCount}</strong>
            </span>
          </div>

          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <h3 style={{ margin: 0 }}>Scores</h3>
              <BabbleTileBuddy mood={buddyMood} />
            </div>
            <div style={{ fontSize: 16, marginTop: 8 }}>
              {me === 'spectator' ? (
                <>Host: <b>{game.scores.host}</b><br />Guest: <b>{game.scores.guest}</b></>
              ) : (
                <>You: <b>{game.scores[me] || 0}</b><br />Opponent: <b>{game.scores[theirs] || 0}</b></>
              )}
            </div>
          </div>

          {me !== 'spectator' && (
            <>
              <h3 style={{ marginTop: 16 }}>Chat</h3>
              <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: '10px 8px', height: 180, overflow: 'auto', background: '#fafafa', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {game.chat.map((m) => (
                  <div key={m.id} style={{ display: 'flex', justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
                    <div style={{
                      background: m.mine ? '#e3f2fd' : '#fff', border: `1px solid ${m.mine ? '#bbdefb' : '#e0e0e0'}`, padding: '6px 10px 8px',
                      borderRadius: m.mine ? '16px 16px 0 16px' : '16px 16px 16px 0', maxWidth: '82%', fontSize: 14, boxShadow: '0 1px 2px rgba(0,0,0,.08)',
                    }}>
                      <div style={{ fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', opacity: 0.6, marginBottom: 2, textAlign: m.mine ? 'right' : 'left' }}>{m.mine ? 'You' : 'Them'}</div>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
                    </div>
                  </div>
                ))}
                <div ref={chatEnd} />
              </div>
              <form onSubmit={send} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Type a message…" maxLength={500} style={{ flex: 1, padding: 8 }} />
                <button>Send</button>
              </form>
            </>
          )}

          <MyBabbleGames title="Manage my games" compact />
        </div>
      </div>
    </div>
  )
}

/** Your Babble games as cards (or a compact stack beside a game). */
export function MyBabbleGames({ title, compact = false }: { title: string; compact?: boolean }) {
  const [games, setGames] = useState<BabbleSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const load = useCallback(() => {
    api<{ games: BabbleSummary[] }>('babble').then((r) => setGames(r.games)).catch((e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  const remove = async (g: BabbleSummary) => {
    if (!confirm(`Delete "${g.title}"? This cannot be undone.`)) return
    setDeleting(g.id)
    try { await api(`babble/${g.id}`, { method: 'DELETE' }); load() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setDeleting(null) }
  }

  const Heading = compact ? 'h3' : 'h2'
  return (
    <section style={{ marginTop: compact ? 24 : 32 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Heading style={{ margin: 0 }}>{title}</Heading>
        <Link href="/babble/new" style={{ fontSize: 14 }}>Start a new game →</Link>
      </div>
      {error && <div className="dj-note" style={{ borderColor: '#e57373', background: '#ffebee', marginTop: 12 }}>{error}</div>}
      {!games ? <p style={{ marginTop: 12 }}>Loading games…</p> : games.length === 0 ? (
        <p style={{ marginTop: 12 }}>No games yet. Deal one and share the link with a friend.</p>
      ) : (
        <div style={compact ? { display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 } : { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginTop: 16 }}>
          {games.map((g) => (
            <div key={g.id} style={{ border: '1px solid #e0e0e0', borderRadius: compact ? 10 : 12, padding: compact ? 12 : 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <h3 style={{ margin: '0 0 4px', fontSize: compact ? 16 : 18 }}>{g.title}</h3>
                <div style={{ fontSize: 13, opacity: 0.8 }}>Role: {g.role} • Status: {g.status}</div>
              </div>
              <div style={{ fontSize: 14 }}>Score: <b>{g.myScore}</b> — {g.theirScore}</div>
              <div style={{ fontSize: 13, color: g.myTurn ? '#2e7d32' : '#555' }}>
                {g.status === 'finished' ? 'Finished' : g.joined ? (g.myTurn ? 'Your turn' : 'Waiting for opponent') : 'Waiting for opponent to join'}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
                <Link href={`/babble/${g.id}`} style={{ flex: 1, textAlign: 'center', padding: '8px 12px', border: '1px solid #1976d2', borderRadius: 8 }}>Open game</Link>
                {g.role === 'host' && (
                  <button onClick={() => remove(g)} disabled={deleting === g.id} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d32f2f', background: '#fbe9e7' }}>
                    {deleting === g.id ? 'Deleting…' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
