/**
 * Leopardy: a quiz board of categories and clues, run by a host, with teams
 * buzzing in to answer. These are the rules, kept free of storage so the
 * server and the tests share them.
 *
 * On Firebase every browser changed the game itself in a transaction. Here
 * the browser only says what it wants to happen (an Action); the server
 * checks who is asking and applies it with apply().
 */

export type Clue = { value: number; prompt: string; answer: string }
export type Category = { name: string; clues: Clue[] }
export type BoardData = { title: string; categories: Category[] }

export type Cell = { revealed: boolean; done: boolean }
export type Team = { id: string; name: string; uid: string; score: number; disabled: boolean }
export type JoinRequest = { id: string; name: string; uid: string; ts: number }

export type LeopardyState = {
  board: Cell[][]
  activeClue: { catIdx: number; clueIdx: number; value: number; startedAt: number } | null
  showAnswer: boolean
  teams: Team[]
  pendingTeams: JoinRequest[]
  buzzer: { teamId: string; lockedAt: number; expiresAt: number } | null
  winner: { id: string; name: string; score: number } | null
}

export type Action =
  | { type: 'pick'; catIdx: number; clueIdx: number }
  | { type: 'toggleAnswer' }
  | { type: 'skip' }
  | { type: 'correct'; teamId: string }
  | { type: 'incorrect'; teamId: string }
  | { type: 'reset' }
  | { type: 'approve'; id: string }
  | { type: 'reject'; id: string }
  | { type: 'join'; name: string }
  | { type: 'buzz' }
  | { type: 'timeout' }

/** How long a team that buzzed has to answer before it loses the clue's value. */
export const BUZZ_DURATION_MS = 33_000

const HOST_ONLY = new Set<Action['type']>(['pick', 'toggleAnswer', 'skip', 'correct', 'incorrect', 'reset', 'approve', 'reject'])

/** A refusal to show the person who asked. */
export class LeopardyError extends Error {}

export function emptyBoard(data: BoardData): Cell[][] {
  return data.categories.map((cat) => cat.clues.map(() => ({ revealed: false, done: false })))
}

export function freshState(data: BoardData): LeopardyState {
  return { board: emptyBoard(data), activeClue: null, showAnswer: false, teams: [], pendingTeams: [], buzzer: null, winner: null }
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const millis = (v: unknown): number => {
  if (typeof v === 'number') return v
  if (typeof v === 'string') return Date.parse(v) || 0
  // A Firestore Timestamp, as exported: { seconds, nanoseconds } or { _seconds }.
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return num(o.seconds ?? o._seconds) * 1000
  }
  return 0
}

/**
 * Any stored state, including one carried over from Firestore (a flat board
 * of { cIdx, rIdx, revealed, done }, Timestamps for times) or none at all,
 * as a whole LeopardyState for this board.
 */
export function normalize(raw: unknown, data: BoardData): LeopardyState {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const board = emptyBoard(data)
  if (Array.isArray(s.board)) {
    if (Array.isArray(s.board[0])) {
      ;(s.board as unknown[][]).forEach((col, c) => col.forEach((cell, r) => {
        const x = cell as Partial<Cell> | null
        if (board[c]?.[r] && x) board[c][r] = { revealed: !!x.revealed, done: !!x.done }
      }))
    } else {
      for (const cell of s.board as Array<Record<string, unknown>>) {
        const c = num(cell?.cIdx, -1), r = num(cell?.rIdx, -1)
        if (board[c]?.[r]) board[c][r] = { revealed: !!cell.revealed, done: !!cell.done }
      }
    }
  }
  const ac = s.activeClue as Record<string, unknown> | null | undefined
  const activeClue = ac && data.categories[num(ac.catIdx, -1)]?.clues[num(ac.clueIdx, -1)]
    ? { catIdx: num(ac.catIdx), clueIdx: num(ac.clueIdx), value: num(ac.value, data.categories[num(ac.catIdx)].clues[num(ac.clueIdx)].value), startedAt: millis(ac.startedAt) }
    : null
  const bz = s.buzzer as Record<string, unknown> | null | undefined
  const teams = (Array.isArray(s.teams) ? s.teams : []).map((t: Record<string, unknown>) => ({
    id: String(t.id ?? ''), name: String(t.name ?? ''), uid: String(t.uid ?? ''), score: num(t.score), disabled: !!t.disabled,
  }))
  const pendingTeams = (Array.isArray(s.pendingTeams) ? s.pendingTeams : []).map((t: Record<string, unknown>) => ({
    id: String(t.id ?? ''), name: String(t.name ?? ''), uid: String(t.uid ?? ''), ts: num(t.ts),
  }))
  const w = s.winner as Record<string, unknown> | null | undefined
  return {
    board,
    activeClue,
    showAnswer: !!s.showAnswer,
    teams,
    pendingTeams,
    buzzer: bz && typeof bz.teamId === 'string' ? { teamId: bz.teamId, lockedAt: millis(bz.lockedAt), expiresAt: millis(bz.expiresAt) } : null,
    winner: w && typeof w.id === 'string' ? { id: w.id, name: String(w.name ?? ''), score: num(w.score) } : null,
  }
}

function newId(): string {
  return globalThis.crypto.randomUUID()
}

/**
 * The state after `action`, by `uid` (`isHost` when that is the game's host),
 * at time `now`. Throws LeopardyError when the action is not allowed. Moves
 * that no longer apply (a clue already done, a buzzer already taken) return
 * the state unchanged, as the Firebase transactions did.
 */
export function apply(data: BoardData, st: LeopardyState, action: Action, uid: string, isHost: boolean, now: number): LeopardyState {
  if (HOST_ONLY.has(action.type) && !isHost) throw new LeopardyError('Only the host can do that')
  const s: LeopardyState = structuredClone(st)
  const clueValue = () => s.activeClue?.value ?? 0

  switch (action.type) {
    case 'pick': {
      const clue = data.categories[action.catIdx]?.clues[action.clueIdx]
      const cell = s.board[action.catIdx]?.[action.clueIdx]
      if (!clue || !cell) throw new LeopardyError('No such clue')
      if (cell.done) return st
      cell.revealed = true
      s.activeClue = { catIdx: action.catIdx, clueIdx: action.clueIdx, value: clue.value, startedAt: now }
      s.showAnswer = false
      s.buzzer = null
      s.teams = s.teams.map((t) => ({ ...t, disabled: false }))
      return s
    }
    case 'toggleAnswer':
      if (!s.activeClue) return st
      s.showAnswer = !s.showAnswer
      return s
    case 'skip': {
      if (!s.activeClue) return st
      const { catIdx, clueIdx } = s.activeClue
      s.board[catIdx][clueIdx] = { revealed: true, done: true }
      s.activeClue = null
      s.buzzer = null
      s.showAnswer = false
      s.teams = s.teams.map((t) => ({ ...t, disabled: false }))
      return s
    }
    case 'correct': {
      if (!s.activeClue) return st
      const value = clueValue()
      if (!s.teams.some((t) => t.id === action.teamId)) throw new LeopardyError('No such team')
      s.teams = s.teams.map((t) => (t.id === action.teamId ? { ...t, score: t.score + value } : t))
      const { catIdx, clueIdx } = s.activeClue
      s.board[catIdx][clueIdx] = { revealed: true, done: true }
      s.activeClue = null
      s.buzzer = null
      s.showAnswer = false
      const allDone = s.board.every((col) => col.every((c) => c.done))
      const best = allDone ? s.teams.reduce<Team | null>((b, t) => (!b || t.score > b.score ? t : b), null) : null
      s.winner = best ? { id: best.id, name: best.name, score: best.score } : null
      return s
    }
    case 'incorrect': {
      if (!s.activeClue) return st
      const value = clueValue()
      if (!s.teams.some((t) => t.id === action.teamId)) throw new LeopardyError('No such team')
      s.teams = s.teams.map((t) => (t.id === action.teamId ? { ...t, score: t.score - value, disabled: true } : t))
      s.buzzer = null
      s.showAnswer = false
      return s
    }
    case 'reset':
      return freshState(data)
    case 'approve': {
      const found = s.pendingTeams.find((t) => t.id === action.id)
      if (!found) return st
      s.pendingTeams = s.pendingTeams.filter((t) => t.id !== action.id)
      s.teams.push({ id: found.id, name: found.name, uid: found.uid, score: 0, disabled: false })
      return s
    }
    case 'reject':
      s.pendingTeams = s.pendingTeams.filter((t) => t.id !== action.id)
      return s
    case 'join': {
      const name = action.name.trim().slice(0, 40)
      if (!name) throw new LeopardyError('Give your team a name')
      if (s.teams.some((t) => t.uid === uid)) throw new LeopardyError('You are already on a team')
      if (s.pendingTeams.some((t) => t.uid === uid)) throw new LeopardyError('Your request is waiting for the host')
      if (s.pendingTeams.length >= 50) throw new LeopardyError('Too many requests waiting; ask the host')
      s.pendingTeams.push({ id: newId(), name, uid, ts: now })
      return s
    }
    case 'buzz': {
      const me = s.teams.find((t) => t.uid === uid)
      if (!me) throw new LeopardyError('Join a team to buzz in')
      if (!s.activeClue) return st
      if (s.buzzer && s.buzzer.expiresAt > now) return st
      if (me.disabled) return st
      s.buzzer = { teamId: me.id, lockedAt: now, expiresAt: now + BUZZ_DURATION_MS }
      return s
    }
    case 'timeout': {
      // Anyone watching may report that time ran out; the clock decides.
      const b = s.buzzer
      if (!b || now <= b.expiresAt) return st
      const value = clueValue()
      s.teams = s.teams.map((t) => (t.id === b.teamId ? { ...t, score: t.score - value, disabled: true } : t))
      s.buzzer = null
      return s
    }
  }
}

/** An action from a request body, checked field by field. */
export function actionFrom(v: unknown): Action {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : -1)
  const str = (x: unknown) => (typeof x === 'string' ? x : '')
  switch (a.type) {
    case 'pick': return { type: 'pick', catIdx: int(a.catIdx), clueIdx: int(a.clueIdx) }
    case 'correct': case 'incorrect': return { type: a.type, teamId: str(a.teamId) }
    case 'approve': case 'reject': return { type: a.type, id: str(a.id) }
    case 'join': return { type: 'join', name: str(a.name) }
    case 'toggleAnswer': case 'skip': case 'reset': case 'buzz': case 'timeout': return { type: a.type }
  }
  throw new LeopardyError('No such action')
}

/**
 * A board from pasted or generated JSON, checked. Clue text may be under
 * `prompt` or `question`. Throws LeopardyError naming what is wrong.
 */
export function boardFrom(v: unknown): BoardData {
  const o = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null
  if (!o) throw new LeopardyError('Expected a JSON object')
  if (!Array.isArray(o.categories) || o.categories.length === 0) throw new LeopardyError('The JSON needs a categories list')
  if (o.categories.length > 10) throw new LeopardyError('At most 10 categories')
  const categories = o.categories.map((c: Record<string, unknown>, i: number) => {
    if (!c || typeof c !== 'object') throw new LeopardyError(`Category ${i + 1} is not an object`)
    const clues = Array.isArray(c.clues) ? c.clues : []
    if (clues.length === 0) throw new LeopardyError(`Category ${i + 1} has no clues`)
    if (clues.length > 10) throw new LeopardyError(`Category ${i + 1} has more than 10 clues`)
    return {
      name: String(c.name ?? `Category ${i + 1}`).slice(0, 80),
      clues: clues.map((q: Record<string, unknown>, j: number) => {
        const prompt = String(q?.prompt ?? q?.question ?? '').slice(0, 1000)
        if (!prompt) throw new LeopardyError(`Clue ${j + 1} of category ${i + 1} has no prompt`)
        return { value: num(Number(q.value), (j + 1) * 100), prompt, answer: String(q.answer ?? '').slice(0, 1000) }
      }),
    }
  })
  return { title: String(o.title ?? 'Leopardy').slice(0, 120) || 'Leopardy', categories }
}

export type Role = 'host' | 'player' | 'viewer'

/** What one person may see of a game: answers stay with the host until shown. */
export function viewFor(data: BoardData, s: LeopardyState, role: Role) {
  if (role === 'host') return { data, state: s, answer: null as string | null }
  const hidden: BoardData = { title: data.title, categories: data.categories.map((c) => ({ name: c.name, clues: c.clues.map((q) => ({ value: q.value, prompt: '', answer: '' })) })) }
  // Only the clue being played is shown, and its answer only once the host shows it.
  if (s.activeClue) {
    const q = data.categories[s.activeClue.catIdx].clues[s.activeClue.clueIdx]
    hidden.categories[s.activeClue.catIdx].clues[s.activeClue.clueIdx] = { value: q.value, prompt: q.prompt, answer: '' }
  }
  const answer = s.activeClue && s.showAnswer ? data.categories[s.activeClue.catIdx].clues[s.activeClue.clueIdx].answer : null
  return { data: hidden, state: s, answer }
}

/** The JSON schema a generated board must match. */
export const BOARD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'categories'],
  properties: {
    title: { type: 'string' },
    categories: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'clues'],
        properties: {
          name: { type: 'string' },
          clues: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['value', 'prompt', 'answer'],
              properties: { value: { type: 'integer' }, prompt: { type: 'string' }, answer: { type: 'string' } },
            },
          },
        },
      },
    },
  },
} as const

export const BOARD_SYSTEM = [
  'You write boards for Leopardy, a classroom quiz game: categories of clues worth 100 to 500 points.',
  'Produce 4-6 categories, each with 5 clues valued 100, 200, 300, 400, 500, getting harder as the value rises.',
  'Each prompt is a concise question; each answer is concise, with no extra formatting.',
  'If the topic names a subject or grade, match its difficulty and vocabulary.',
].join(' ')
