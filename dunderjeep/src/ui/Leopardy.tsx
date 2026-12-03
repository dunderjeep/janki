'use client'
/**
 * The Leopardy board. Two ways to use it:
 * - Quick play (no `live`): one screen, the person at it runs everything.
 * - A saved game (`live`): the server holds the game and every screen
 *   follows it; a host runs it, players join as teams and buzz, the class view
 *   just watches.
 * Both go through the same rules (../leopardy/logic): quick play applies them
 * here, a live game sends each move to the server.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { styled } from '@mui/material/styles'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import CloseIcon from '@mui/icons-material/Close'
import { apply, BUZZ_DURATION_MS, freshState, LeopardyError, type Action, type BoardData, type LeopardyState, type Role } from '../leopardy/logic'

export type LiveProps = {
  gameId: string
  role: Role
  state: LeopardyState
  /** The shown answer, for those who don't hold the answers (players, the class view). */
  answer: string | null
  you: string | null
  /** Server clock minus this browser's, so the buzzer countdown agrees across screens. */
  skew: number
  act: (a: Action) => Promise<void>
}

const BoardPaper = styled(Paper)(({ theme }) => ({ padding: theme.spacing(1.5), borderRadius: 16 }))

const TileButton = styled(Button)({
  height: 84,
  fontWeight: 900,
  letterSpacing: 1,
  fontSize: 20,
  color: '#fbeec7',
  background: '#8c5c2c',
  border: '2px solid rgba(31, 20, 11, 0.4)',
  boxShadow: '0 6px 0 rgba(31, 20, 11, 0.35)',
  '&:hover': { background: '#9d6a32' },
  '&:disabled': { background: '#5a4125', color: 'rgba(251, 238, 199, 0.6)', boxShadow: 'none' },
})

const Muted = ({ children }: { children: React.ReactNode }) => <Typography variant="body2" color="text.secondary">{children}</Typography>

const safari = { sand: '#f5e2c4', stone: 'rgba(31, 20, 11, 0.65)', leather: '#8c5c2c', leatherDeep: '#3b2a1a', acacia: '#6b8f3f', sunrise: '#e7c35f' }

// A repeating leopard print without image files.
const leopardPrint = {
  backgroundColor: '#d9b26d',
  backgroundImage: `
    radial-gradient(circle at 20% 25%, rgba(53, 34, 14, 0.8) 0, rgba(53, 34, 14, 0.8) 16px, transparent 18px),
    radial-gradient(circle at 70% 35%, rgba(53, 34, 14, 0.7) 0, rgba(53, 34, 14, 0.7) 14px, transparent 17px),
    radial-gradient(circle at 35% 70%, rgba(53, 34, 14, 0.75) 0, rgba(53, 34, 14, 0.75) 18px, transparent 21px),
    radial-gradient(circle at 80% 75%, rgba(53, 34, 14, 0.65) 0, rgba(53, 34, 14, 0.65) 15px, transparent 18px),
    radial-gradient(circle at 55% 55%, rgba(0, 0, 0, 0.18) 0, rgba(0, 0, 0, 0.18) 32px, transparent 36px)
  `,
  backgroundSize: '180px 180px',
  backgroundRepeat: 'repeat',
}

export default function Leopardy({ data, live, musicSrc }: { data: BoardData; live?: LiveProps; musicSrc?: string }) {
  const isLive = !!live
  const role: Role = live?.role ?? 'viewer'
  const isHost = role === 'host'
  const isPlayer = role === 'player'
  // Quick play: the person at the screen does the host's job.
  const runs = isHost || !isLive

  const [local, setLocal] = useState<LeopardyState>(() => freshState(data))
  const [joinName, setJoinName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const localSeat = useRef(0)

  const st = live ? live.state : local
  const skew = live?.skew ?? 0

  const dispatch = async (a: Action) => {
    setError(null)
    if (live) {
      try { await live.act(a) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
      return
    }
    try {
      // Quick play gives each team made here its own seat.
      const uid = a.type === 'join' ? `local-${++localSeat.current}` : 'local'
      setLocal(apply(data, local, a, uid, true, Date.now()))
    } catch (e) {
      setError(e instanceof LeopardyError ? e.message : String(e))
    }
  }

  const rowCount = useMemo(() => Math.max(...data.categories.map((c) => c.clues.length)), [data])
  const active = st.activeClue
  const current = active ? data.categories[active.catIdx]?.clues[active.clueIdx] ?? null : null
  const shownAnswer = live && !isHost ? live.answer : current?.answer ?? null

  const myTeam = useMemo(() => (live?.you ? st.teams.find((t) => t.uid === live.you) : undefined), [st.teams, live?.you])
  const waiting = live?.you ? st.pendingTeams.some((t) => t.uid === live.you) : false
  const buzzer = st.buzzer
  const canBuzz = Boolean(isLive && isPlayer && myTeam && active && (!buzzer || buzzer.teamId === myTeam.id) && !myTeam.disabled)
  const buzzerTeam = buzzer ? st.teams.find((t) => t.id === buzzer.teamId) : null

  // The buzzer countdown, and telling the server when it runs out.
  const [countdownMs, setCountdownMs] = useState<number | null>(null)
  const reported = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  useEffect(() => {
    if (!buzzer) {
      setCountdownMs(null)
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
      return
    }
    const tick = () => {
      const left = Math.max(0, buzzer.expiresAt - (Date.now() + skew))
      setCountdownMs(left)
      if (left === 0 && isLive && reported.current !== buzzer.expiresAt) {
        reported.current = buzzer.expiresAt
        void dispatch({ type: 'timeout' })
      }
    }
    tick()
    const id = setInterval(tick, 200)
    if (musicSrc && !audioRef.current) {
      const audio = new Audio(musicSrc)
      audio.loop = true
      audio.volume = 0.25
      audio.play().catch(() => {})
      audioRef.current = audio
    }
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buzzer?.teamId, buzzer?.expiresAt, skew, isLive, musicSrc])

  const countdownPie = (size = 72, dark = false) => {
    if (typeof countdownMs !== 'number') return null
    const pct = Math.min(100, Math.max(0, (countdownMs / BUZZ_DURATION_MS) * 100))
    const secs = Math.max(0, Math.ceil(countdownMs / 1000))
    return (
      <div style={{
        width: size, height: size, borderRadius: '50%',
        background: `conic-gradient(#10b981 ${pct}%, ${dark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.08)'} ${pct}% 100%)`,
        display: 'grid', placeItems: 'center', boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
        color: dark ? '#e2e8f0' : '#0f172a', fontWeight: 900, fontSize: size > 72 ? 22 : 16,
      }}>{secs}s</div>
    )
  }

  // Read after hydration, so the server's HTML and the first client render agree.
  const [shareBase, setShareBase] = useState('')
  useEffect(() => setShareBase(window.location.origin), [])

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, minHeight: '100vh', color: safari.stone, ...leopardPrint }}>
      <Stack spacing={2} sx={{ maxWidth: 1280, mx: 'auto', width: '100%' }}>
        <BoardPaper elevation={1} sx={{ backgroundColor: 'rgba(255, 247, 230, 0.9)', border: '1px solid rgba(31, 20, 11, 0.12)' }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
            <Typography variant="h5" fontWeight={800} color={safari.leatherDeep}>{data.title || 'Leopardy'}</Typography>
            {runs && (
              <IconButton sx={{ color: safari.leatherDeep, backgroundColor: 'rgba(0,0,0,0.04)' }} onClick={() => dispatch({ type: 'reset' })} title="Reset board">
                <RestartAltIcon />
              </IconButton>
            )}
          </Stack>
        </BoardPaper>

        {error && <Alert severity="warning" onClose={() => setError(null)} sx={{ borderRadius: 2 }}>{error}</Alert>}

        <BoardPaper elevation={0} sx={{ backgroundColor: 'rgba(255, 247, 230, 0.86)', border: '1px dashed rgba(31, 20, 11, 0.08)' }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap" alignItems="center" justifyContent="center">
              {st.teams.length === 0 && <Muted>{runs ? 'No teams yet — add or approve teams here.' : 'No teams yet — send a join request below.'}</Muted>}
              {st.teams.map((t) => (
                <Chip key={t.id} label={`${t.name}: ${t.score}`} variant="outlined"
                  sx={{ fontWeight: 700, backgroundColor: 'rgba(255,255,255,0.82)', color: safari.leatherDeep, borderColor: safari.leather }} />
              ))}
            </Stack>

            {runs && (
              <Stack spacing={1}>
                <Muted>{isLive ? 'Join requests — click to let a team in' : 'Teams waiting — click to add'}</Muted>
                {st.pendingTeams.length === 0 ? (
                  <Muted>{isLive ? 'Waiting for players to ask to join.' : 'Type a team name below.'}</Muted>
                ) : (
                  <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                    {st.pendingTeams.map((p) => (
                      <Chip key={p.id} label={p.name} onClick={() => dispatch({ type: 'approve', id: p.id })}
                        onDelete={() => dispatch({ type: 'reject', id: p.id })} deleteIcon={<CloseIcon />}
                        sx={{ backgroundColor: 'rgba(255,255,255,0.9)', border: `1px solid ${safari.leather}`, color: safari.leatherDeep }} />
                    ))}
                  </Stack>
                )}
              </Stack>
            )}

            {myTeam ? (
              <Stack spacing={1}>
                <Muted>Your team</Muted>
                <Paper elevation={0} sx={{ px: 2, py: 1.2, borderRadius: 2, border: '1px solid rgba(31,20,11,0.1)', backgroundColor: 'rgba(255,255,255,0.9)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
                  <Typography fontWeight={800}>{myTeam.name}</Typography>
                  <Chip label={`$${myTeam.score || 0}`} color="primary" variant="outlined" />
                </Paper>
                {myTeam.disabled && <Alert severity="warning" sx={{ borderRadius: 2 }}>You’re locked out for this clue. Wait for the next question.</Alert>}
              </Stack>
            ) : waiting ? (
              <Muted>Your request is with the host.</Muted>
            ) : (!isLive || isPlayer) && (
              <Stack component="form" direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', md: 'center' }} justifyContent="center"
                onSubmit={(e: React.FormEvent) => { e.preventDefault(); if (joinName.trim()) { void dispatch({ type: 'join', name: joinName }); setJoinName('') } }}>
                <TextField label="Team name" value={joinName} onChange={(e) => setJoinName(e.target.value)} size="small" sx={{ minWidth: 220, backgroundColor: '#fff', borderRadius: 1 }} />
                <Button type="submit" variant="contained" sx={{ backgroundColor: safari.acacia, '&:hover': { backgroundColor: '#5c7d37' } }}>
                  {isLive ? 'Request to join' : 'Add team'}
                </Button>
              </Stack>
            )}
          </Stack>
        </BoardPaper>

        {isLive && active && (
          <Alert severity={buzzerTeam ? 'info' : 'warning'} sx={{ borderRadius: 2, display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>{buzzerTeam ? `${buzzerTeam.name} is answering…` : 'Buzzers are open. First team to buzz gets control.'}</span>
            {countdownPie(48, false)}
          </Alert>
        )}
        {st.winner && <Alert severity="success" sx={{ borderRadius: 2, fontWeight: 700 }}>🎉 {st.winner.name} wins with ${st.winner.score}!</Alert>}

        {isLive && isPlayer && myTeam && active && (
          <Box>
            <Button fullWidth size="large" onClick={() => dispatch({ type: 'buzz' })} disabled={!canBuzz}
              sx={{
                py: 2.5, fontSize: 20, fontWeight: 900, borderRadius: 3,
                background: canBuzz ? 'linear-gradient(135deg, #ef4444, #dc2626)' : '#9ca3af', color: '#fff',
                boxShadow: canBuzz ? '0 12px 30px rgba(239,68,68,0.35)' : 'none',
                '&:hover': { background: canBuzz ? '#dc2626' : '#9ca3af' },
              }}>
              {buzzer && buzzer.teamId === myTeam.id ? 'You’re locked in!' : canBuzz ? 'Buzz in!' : 'Waiting…'}
            </Button>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>{countdownPie(64, true)}</div>
          </Box>
        )}

        <BoardPaper sx={{ backgroundColor: 'rgba(255, 247, 230, 0.88)', border: '1px solid rgba(31, 20, 11, 0.1)', backdropFilter: 'blur(2px)', overflowX: 'auto' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${data.categories.length}, minmax(140px, 1fr))`, gap: 1.25, alignItems: 'stretch' }}>
            {data.categories.map((cat, cIdx) => (
              <Paper key={`h-${cIdx}`} elevation={2} sx={{ p: 1, borderRadius: 2, bgcolor: safari.leatherDeep, color: safari.sunrise, border: '1px solid rgba(255,255,255,0.06)', textAlign: 'center' }}>
                <Typography variant="subtitle2" sx={{ textTransform: 'uppercase' }} fontWeight={800}>{cat.name}</Typography>
              </Paper>
            ))}
            {Array.from({ length: rowCount }).map((_, rIdx) =>
              data.categories.map((cat, cIdx) => {
                const clue = cat.clues[rIdx]
                const cell = st.board[cIdx]?.[rIdx]
                if (!clue || !cell) return <Box key={`e-${cIdx}-${rIdx}`} />
                return (
                  <TileButton key={`t-${cIdx}-${rIdx}`} fullWidth variant="contained" disabled={cell.done || !runs}
                    onClick={() => dispatch({ type: 'pick', catIdx: cIdx, clueIdx: rIdx })}>
                    {!cell.revealed ? `$${clue.value}` : ''}
                  </TileButton>
                )
              }))}
          </Box>
          <Box sx={{ mt: 1 }}><Muted>Tip: click a tile → read the question → show the answer → award or deduct.</Muted></Box>
        </BoardPaper>

        {live && (
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', px: 1 }}>
            <strong>Share:</strong>
            {isHost && <a href={`${shareBase}/leopardy/host/${live.gameId}`} style={{ color: '#0b5f8a' }}>Host link</a>}
            <a href={`${shareBase}/leopardy/play/${live.gameId}`} style={{ color: '#0b5f8a' }}>Player link</a>
            <a href={`${shareBase}/leopardy/view/${live.gameId}`} style={{ color: '#0b5f8a' }}>Class view link</a>
          </Box>
        )}
      </Stack>

      <Dialog open={Boolean(current)} onClose={() => { if (!isLive) void dispatch({ type: 'skip' }) }} maxWidth="sm" fullWidth
        slotProps={{ paper: { sx: { backgroundColor: 'rgba(245, 226, 196, 0.96)', border: '1px solid rgba(31, 20, 11, 0.14)', color: safari.leatherDeep } } }}>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontWeight: 700 }}>
          <span>{active && current ? `${data.categories[active.catIdx].name} — $${current.value}` : ''}</span>
        </DialogTitle>
        <DialogContent>
          <Box sx={{ py: 2 }}>
            <Typography variant="h5" textAlign="center">{current?.prompt}</Typography>
            {isHost && <Typography variant="body1" textAlign="center" color="success.main" fontWeight={700} sx={{ mt: 2 }}>Answer: {current?.answer}</Typography>}
            {!isHost && st.showAnswer && shownAnswer && (
              <Typography variant="h4" textAlign="center" color="success.main" fontWeight={800} sx={{ mt: 2 }}>{shownAnswer}</Typography>
            )}
            {countdownMs !== null && <Box sx={{ mt: 3, display: 'flex', justifyContent: 'center' }}>{countdownPie(96, true)}</Box>}
          </Box>
          <Divider sx={{ my: 2 }} />
          {runs && (
            <Stack direction="row" spacing={1}>
              <Button variant="contained" onClick={() => dispatch({ type: 'toggleAnswer' })}
                sx={{ backgroundColor: safari.acacia, color: '#fff', '&:hover': { backgroundColor: '#5c7d37' } }}>
                {st.showAnswer ? 'Hide answer' : 'Show answer'}
              </Button>
              <Button variant="outlined" onClick={() => dispatch({ type: 'skip' })} sx={{ borderColor: safari.leather, color: safari.leatherDeep }}>Skip</Button>
            </Stack>
          )}
          {isLive && isPlayer && myTeam && (
            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              <Button variant="contained" disabled={!canBuzz} onClick={() => dispatch({ type: 'buzz' })}
                sx={{ backgroundColor: safari.acacia, '&:hover': { backgroundColor: '#5c7d37' } }}>
                {buzzer && buzzer.teamId === myTeam.id ? 'You’re answering…' : 'Buzz in'}
              </Button>
            </Stack>
          )}
        </DialogContent>
        {runs && (
          <DialogActions sx={{ flexWrap: 'wrap', gap: 1.5 }}>
            {st.teams.map((t) => (
              <Stack key={t.id} direction="row" spacing={1}>
                <Button variant="contained" onClick={() => dispatch({ type: 'correct', teamId: t.id })}
                  sx={{ backgroundColor: safari.acacia, '&:hover': { backgroundColor: '#5c7d37' } }}>
                  +{current?.value} {t.name}
                </Button>
                <Button variant="contained" onClick={() => dispatch({ type: 'incorrect', teamId: t.id })}
                  sx={{ backgroundColor: safari.leather, color: '#fff', '&:hover': { backgroundColor: '#7c5127' } }}>
                  −{current?.value}
                </Button>
              </Stack>
            ))}
          </DialogActions>
        )}
      </Dialog>
    </Box>
  )
}
