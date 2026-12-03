'use client'
/**
 * Leopardy's pages beyond the board: the games you host or play, making a
 * game from JSON or a generated board, and a saved game followed live.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Divider from '@mui/material/Divider'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Leopardy from './Leopardy'
import { api, useLive, useMe } from './client'
import type { LeopardySummary } from '../leopardy/store'
import type { Action, BoardData, LeopardyState, Role } from '../leopardy/logic'

const paperStyle = { padding: 16, borderRadius: 12, border: '1px solid #e0e0e0' }
const promptIdeas = [
  'Grade 10 physics: kinematics, energy, waves, electricity',
  'Canadian history: confederation, world wars, indigenous history, modern politics',
  'Intro Spanish vocabulary: food, travel, family, school, verbs',
  'Algebra review: linear equations, factoring, quadratics, exponents, word problems',
]

const exampleJson = JSON.stringify({
  title: 'World Biomes Leopardy',
  categories: [
    { name: 'Rainforest', clues: [
      { value: 100, prompt: 'Average temp range of tropical rainforests?', answer: '20-25°C year-round' },
      { value: 200, prompt: 'Why do rainforests have thin topsoil?', answer: 'Rapid decomposition and uptake by plants' },
      { value: 300, prompt: 'One animal adaptation to canopy life:', answer: 'Prehensile tails (e.g., spider monkeys)' },
      { value: 400, prompt: 'How deforestation impacts carbon cycle?', answer: 'Less CO₂ uptake, more released from burning/decay' },
      { value: 500, prompt: 'Name the forest layer with little sunlight reaching ground.', answer: 'Understory' },
    ] },
    { name: 'Desert', clues: [
      { value: 100, prompt: 'Annual rainfall threshold for deserts?', answer: 'Less than ~25 cm' },
      { value: 200, prompt: 'Adaptation of camels for water storage:', answer: 'Store fat in humps, conserve water' },
      { value: 300, prompt: 'Daily temp pattern of hot deserts:', answer: 'High daytime, rapid nighttime cooling' },
      { value: 400, prompt: 'Example of drought-avoidance plant strategy:', answer: 'Ephemeral plants completing life cycle after rain' },
      { value: 500, prompt: 'Term for water-harvesting surface dew collection:', answer: 'Fog harvesting' },
    ] },
    { name: 'Tundra', clues: [
      { value: 100, prompt: 'Soil condition that restricts deep roots:', answer: 'Permafrost' },
      { value: 200, prompt: 'Typical vegetation type:', answer: 'Low shrubs, mosses, lichens' },
      { value: 300, prompt: 'Why are bogs common in tundra?', answer: 'Poor drainage over permafrost' },
      { value: 400, prompt: 'Animal with seasonal coat change to white:', answer: 'Arctic hare / fox / ptarmigan' },
      { value: 500, prompt: 'Two key climate traits of tundra:', answer: 'Short cool summers; long cold winters' },
    ] },
    { name: 'Oceans', clues: [
      { value: 100, prompt: 'Zone with enough light for photosynthesis:', answer: 'Photic / euphotic zone' },
      { value: 200, prompt: 'Why coral bleaching happens:', answer: 'Loss of symbiotic zooxanthellae under stress' },
      { value: 300, prompt: 'Term for nutrient-rich, cold water rising to surface:', answer: 'Upwelling' },
      { value: 400, prompt: 'One ocean acidification impact on organisms:', answer: 'Harder to form calcium carbonate shells' },
      { value: 500, prompt: 'Deep sea energy source independent of sunlight:', answer: 'Chemosynthesis at hydrothermal vents' },
    ] },
  ],
}, null, 2)

/** /leopardy/games: your games, and a form to make one. */
export function LeopardyGames({ signInHref = '/login' }: { signInHref?: string }) {
  const me = useMe()
  const signedIn = !!me && !me.guest
  const [games, setGames] = useState<LeopardySummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [jsonText, setJsonText] = useState(exampleJson)
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [promptText, setPromptText] = useState('')
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)

  const load = useCallback(() => {
    api<{ games: LeopardySummary[] }>('leopardy').then((r) => setGames(r.games)).catch((e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  const parsed = useMemo(() => {
    try { return jsonText.trim() ? JSON.parse(jsonText) : null } catch { return 'invalid' as const }
  }, [jsonText])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreateError(null)
    if (parsed === 'invalid' || !parsed) { setCreateError('The JSON is not valid.'); return }
    setCreating(true)
    try {
      await api('leopardy', { body: { board: parsed } })
      setJsonText('')
      load()
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
    }
  }

  const run = async (id: string, what: () => Promise<unknown>) => {
    setBusyId(id)
    setError(null)
    try { await what(); load() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusyId(null) }
  }

  const generate = async () => {
    setGenerateError(null)
    if (!promptText.trim()) { setGenerateError('Enter a topic or prompt.'); return }
    setGenerating(true)
    try {
      const { board } = await api<{ board: BoardData }>('leopardy/generate', { body: { topic: promptText } })
      setJsonText(JSON.stringify(board, null, 2))
    } catch (e) {
      setGenerateError(e instanceof Error ? e.message : String(e))
    } finally {
      setGenerating(false)
    }
  }

  const list = (role: 'host' | 'player') => {
    if (!games) return <p>Loading…</p>
    const mine = games.filter((g) => g.role === role)
    if (mine.length === 0) return <p>{role === 'host' ? 'No games yet.' : 'Games you ask to join show up here.'}</p>
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        {mine.map((g) => (
          <Paper key={g.id} style={paperStyle}>
            <div style={{ fontWeight: 700 }}>{g.title}</div>
            <div style={{ fontSize: 13, opacity: 0.8, marginTop: 6 }}>
              {role === 'host' ? `${g.teams} team${g.teams === 1 ? '' : 's'}` : `Hosted by ${g.hostName || 'someone'}`}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <Button size="small" variant="outlined" component={Link} href={`/leopardy/${role === 'host' ? 'host' : 'play'}/${g.id}`}>Open</Button>
              <Button size="small" variant="outlined" color="secondary" component={Link} href={`/leopardy/view/${g.id}`}>Class view</Button>
              {role === 'host' && (
                <>
                  <Button size="small" variant="outlined" disabled={busyId === g.id}
                    onClick={() => run(g.id, () => api(`leopardy/${g.id}/restart`, { body: {} }))}>Restart</Button>
                  <Button size="small" color="error" variant="outlined" disabled={busyId === g.id}
                    onClick={() => { if (confirm(`Delete game "${g.title}"?`)) void run(g.id, () => api(`leopardy/${g.id}`, { method: 'DELETE' })) }}>Delete</Button>
                </>
              )}
            </div>
          </Paper>
        ))}
      </div>
    )
  }

  return (
    <div className="dj" style={{ maxWidth: 1000, margin: '24px auto', padding: '0 16px', display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <h1 style={{ margin: 0 }}>Leopardy games</h1>
        <Link href="/leopardy">Open quick play →</Link>
      </div>

      {me && !signedIn && (
        <Alert severity="info">
          You can join and play games as a guest. <Link href={signInHref}>Sign in</Link> to make and host your own.
        </Alert>
      )}

      {signedIn && (
        <Paper style={paperStyle}>
          <h2 style={{ marginTop: 0 }}>Make a new game</h2>
          <p style={{ marginTop: 4, fontSize: 14 }}>Paste a board as JSON (a title, and categories of clues with a value, prompt and answer){me?.canGenerate ? ', or generate one from a topic' : ''}.</p>
          <form onSubmit={create} style={{ display: 'grid', gap: 12 }}>
            {me?.canGenerate && (
              <Stack spacing={1}>
                <TextField label="Generate from a topic" value={promptText} onChange={(e) => setPromptText(e.target.value)}
                  placeholder="e.g., Grade 10 geometry review" fullWidth />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                  <Button variant="outlined" onClick={generate} disabled={generating}>{generating ? 'Generating…' : 'Generate'}</Button>
                  <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                    {promptIdeas.map((idea) => <Button key={idea} size="small" variant="text" onClick={() => setPromptText(idea)}>{idea}</Button>)}
                  </Stack>
                </Stack>
                {generateError && <Alert severity="error">{generateError}</Alert>}
              </Stack>
            )}
            <TextField label="Game JSON" value={jsonText} onChange={(e) => setJsonText(e.target.value)} multiline minRows={6} maxRows={20}
              placeholder='{"title": "My Leopardy", "categories": [...]}' />
            {parsed && parsed !== 'invalid' && <Alert severity="success">Looks good. Title: {parsed.title || 'Untitled'}</Alert>}
            {parsed === 'invalid' && <Alert severity="warning">The JSON is not valid yet.</Alert>}
            {createError && <Alert severity="error">{createError}</Alert>}
            <Button type="submit" variant="contained" disabled={creating || parsed === 'invalid' || !jsonText.trim()}>
              {creating ? 'Making…' : 'Make game'}
            </Button>
          </form>
        </Paper>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {signedIn && (
        <Paper style={paperStyle}>
          <h2 style={{ margin: 0 }}>Hosting</h2>
          <Divider style={{ margin: '12px 0' }} />
          {list('host')}
        </Paper>
      )}
      <Paper style={paperStyle}>
        <h2 style={{ margin: 0 }}>Playing</h2>
        <Divider style={{ margin: '12px 0' }} />
        {list('player')}
      </Paper>
    </div>
  )
}

type GameView = { id: string; title: string; role: Role; you: string | null; now: number; data: BoardData; state: LeopardyState; answer: string | null }

/** /leopardy/{host,play,view}/<id>: a saved game, followed live. */
export function LeopardyGame({ gameId, role, musicSrc }: { gameId: string; role: Role; musicSrc?: string }) {
  const { data: game, gone, error } = useLive<GameView>(`leopardy/${gameId}/live?role=${role}`)
  const [skew, setSkew] = useState(0)
  useEffect(() => { if (game) setSkew(game.now - Date.now()) }, [game])

  const act = useCallback(async (a: Action) => { await api(`leopardy/${gameId}/act`, { body: a }) }, [gameId])

  if (gone) return <Box sx={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}><Alert severity="error">This game was deleted.</Alert></Box>
  if (!game) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', minHeight: '60vh', gap: 2 }}>
        {error ? <Alert severity="warning">{error}</Alert> : <><CircularProgress /><div>Loading game…</div></>}
      </Box>
    )
  }
  const label = game.role === 'host' ? 'Host view' : game.role === 'player' ? 'Player view' : 'Class view'
  return (
    <Box sx={{ position: 'relative' }}>
      <Box sx={{ position: 'absolute', top: 12, right: 12, zIndex: 10, px: 1.5, py: 0.5, borderRadius: 999, background: 'rgba(0,0,0,0.5)', color: '#fff', fontSize: 12 }}>
        {label}{error ? ' · reconnecting…' : ''}
      </Box>
      {role === 'host' && game.role !== 'host' && (
        <Alert severity="info" sx={{ borderRadius: 0 }}>Only the game’s host can run it; you are seeing the player view.</Alert>
      )}
      <Leopardy data={game.data} musicSrc={musicSrc}
        live={{ gameId: game.id, role: game.role, state: game.state, answer: game.answer, you: game.you, skew, act }} />
      <Box sx={{ maxWidth: 1100, mx: 'auto', px: 2, py: 2 }}>
        <Typography variant="body2" color="text.secondary">Game {game.id}: {game.title}.</Typography>
      </Box>
    </Box>
  )
}
