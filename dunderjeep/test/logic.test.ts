import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, boardFrom, freshState, normalize, viewFor, BUZZ_DURATION_MS, LeopardyError } from '../src/leopardy/logic'
import { drawTiles, newBoardRows, rowsToMatrix, scoreMove, setCell } from '../src/babble/logic'

const data = boardFrom({
  title: 'T',
  categories: [
    { name: 'A', clues: [{ value: 100, prompt: 'q1', answer: 'a1' }, { value: 200, question: 'q2', answer: 'a2' }] },
  ],
})

test('leopardy: a whole clue, from join to winner', () => {
  let s = freshState(data)
  s = apply(data, s, { type: 'join', name: 'Lions' }, 'p1', false, 0)
  assert.equal(s.pendingTeams.length, 1)
  assert.throws(() => apply(data, s, { type: 'approve', id: s.pendingTeams[0].id }, 'p1', false, 0), LeopardyError)
  s = apply(data, s, { type: 'approve', id: s.pendingTeams[0].id }, 'h', true, 0)
  const team = s.teams[0]
  s = apply(data, s, { type: 'pick', catIdx: 0, clueIdx: 0 }, 'h', true, 0)
  s = apply(data, s, { type: 'buzz' }, 'p1', false, 1000)
  assert.equal(s.buzzer?.teamId, team.id)
  // Too early: nothing happens.
  assert.equal(apply(data, s, { type: 'timeout' }, 'x', false, 1000 + BUZZ_DURATION_MS), s)
  const timedOut = apply(data, s, { type: 'timeout' }, 'x', false, 1001 + BUZZ_DURATION_MS)
  assert.equal(timedOut.teams[0].score, -100)
  assert.equal(timedOut.teams[0].disabled, true)
  s = apply(data, s, { type: 'correct', teamId: team.id }, 'h', true, 2000)
  assert.equal(s.teams[0].score, 100)
  assert.equal(s.board[0][0].done, true)
  assert.equal(s.winner, null)
  s = apply(data, s, { type: 'pick', catIdx: 0, clueIdx: 1 }, 'h', true, 0)
  s = apply(data, s, { type: 'correct', teamId: team.id }, 'h', true, 0)
  assert.deepEqual(s.winner, { id: team.id, name: 'Lions', score: 300 })
})

test('leopardy: players never get answers until shown', () => {
  let s = apply(data, freshState(data), { type: 'pick', catIdx: 0, clueIdx: 1 }, 'h', true, 0)
  let v = viewFor(data, s, 'player')
  assert.equal(v.data.categories[0].clues[0].prompt, '')
  assert.equal(v.data.categories[0].clues[1].prompt, 'q2')
  assert.ok(v.data.categories.every((c) => c.clues.every((q) => q.answer === '')))
  assert.equal(v.answer, null)
  s = apply(data, s, { type: 'toggleAnswer' }, 'h', true, 0)
  v = viewFor(data, s, 'viewer')
  assert.equal(v.answer, 'a2')
})

test('leopardy: a Firestore-era flat board normalizes', () => {
  const s = normalize({ board: [{ cIdx: 0, rIdx: 1, revealed: true, done: true }], buzzer: { teamId: 't', expiresAt: { seconds: 5 } } }, data)
  assert.deepEqual(s.board[0][1], { revealed: true, done: true })
  assert.equal(s.buzzer?.expiresAt, 5000)
})

test('babble: first move must cross the centre, then connect', () => {
  const empty = rowsToMatrix(newBoardRows())
  assert.equal(scoreMove(empty, [{ r: 0, c: 0, letter: 'A' }, { r: 0, c: 1, letter: 'T' }]).ok, false)
  const first = scoreMove(empty, [{ r: 7, c: 7, letter: 'C' }, { r: 7, c: 8, letter: 'A' }, { r: 7, c: 9, letter: 'T' }])
  assert.deepEqual(first, { ok: true, score: (3 + 1 + 1) * 2 })
  let rows = newBoardRows()
  rows = setCell(setCell(setCell(rows, 7, 7, 'C'), 7, 8, 'A'), 7, 9, 'T')
  const board = rowsToMatrix(rows)
  assert.equal(scoreMove(board, [{ r: 0, c: 0, letter: 'A' }, { r: 0, c: 1, letter: 'T' }]).ok, false)
  // One tile under the A makes "AT" downward: scored once, not as a one-letter word plus the cross.
  assert.deepEqual(scoreMove(board, [{ r: 8, c: 8, letter: 'T' }]), { ok: true, score: 1 + 2 * 1 })
  assert.equal(scoreMove(board, [{ r: 7, c: 7, letter: 'X' }]).ok, false)
})

test('babble: drawing leaves the bag smaller by what was drawn', () => {
  const { bag, rack } = drawTiles('ABC', ['Z'], 5)
  assert.equal(bag, '')
  assert.equal(rack.length, 4)
})
