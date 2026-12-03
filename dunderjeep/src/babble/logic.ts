/**
 * Babble: a two-player word game on a 15×15 board with bonus squares.
 * The rules, shared by the server (which decides) and the board (which shows
 * a move's score before it is sent). Free of storage and of React.
 */

export const SIZE = 15

export type Bonus = 'TW' | 'DW' | 'TL' | 'DL' | null
export type Side = 'host' | 'guest'
export type Racks = Record<Side, string[]>
export type Scores = Record<Side, number>
/** A tile from the rack put on the board: `rackIndex` is its place in the rack. */
export type Placement = { r: number; c: number; rackIndex: number; letter: string }

export const BONUS: Bonus[][] = (() => {
  const b: Bonus[][] = Array.from({ length: SIZE }, () => Array<Bonus>(SIZE).fill(null))
  const TW = [[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]]
  const DW = [[1, 1], [2, 2], [3, 3], [4, 4], [10, 10], [11, 11], [12, 12], [13, 13], [1, 13], [2, 12], [3, 11], [4, 10], [10, 4], [11, 3], [12, 2], [13, 1], [7, 7]]
  const TL = [[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]]
  const DL = [[0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12],
    [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11]]
  TW.forEach(([r, c]) => (b[r][c] = 'TW'))
  DW.forEach(([r, c]) => (b[r][c] = 'DW'))
  TL.forEach(([r, c]) => (b[r][c] = 'TL'))
  DL.forEach(([r, c]) => (b[r][c] = 'DL'))
  return b
})()

export const BONUS_LABEL: Record<Exclude<Bonus, null>, string> = {
  TW: 'TRIPLE WORD', DW: 'DOUBLE WORD', TL: 'TRIPLE LETTER', DL: 'DOUBLE LETTER',
}

export const POINTS: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
}

/** About a hundred tiles, weighted like English. */
export const BAG = 'AAAAAAAAABBCCDDDDEEEEEEEEEEEEFFGGGHHIIIIIIIIIJKLLLMMMNNNNNNOOOOOOOOPPQRRRRRRSSSSTTTTTTUUUUVVWWXYYZ'

export const isOcc = (ch: string | undefined) => !!ch && ch !== '.'

export function rackPoints(rack: string[]): number {
  return rack.reduce((sum, ch) => sum + (POINTS[ch] || 0), 0)
}

/** Draws up to `n` tiles at random from `bag` onto `rack`. */
export function drawTiles(bag: string, rack: string[], n: number, random = Math.random): { bag: string; rack: string[] } {
  const arr = bag.split('')
  const out = rack.slice()
  const take = Math.min(Math.max(0, n), arr.length)
  for (let i = 0; i < take; i++) out.push(arr.splice(Math.floor(random() * arr.length), 1)[0])
  return { bag: arr.join(''), rack: out }
}

export function newBoardRows(): string[] {
  return Array.from({ length: SIZE }, () => '.'.repeat(SIZE))
}

export function rowsToMatrix(rows: string[]): string[][] {
  return rows.map((row) => row.split(''))
}

export function setCell(rows: string[], r: number, c: number, letter: string): string[] {
  const ch = letter ? letter[0] : '.'
  return rows.map((row, i) => (i === r ? row.slice(0, c) + ch + row.slice(c + 1) : row))
}

export type MoveCheck = { ok: true; score: number } | { ok: false; reason: string; score: 0 }

/** Checks a move against the board before it, and scores it. Does not check the words are words. */
export function scoreMove(boardBefore: string[][], placements: Array<{ r: number; c: number; letter: string }>): MoveCheck {
  const no = (reason: string): MoveCheck => ({ ok: false, reason, score: 0 })
  if (placements.length === 0) return no('No tiles')
  for (const p of placements) {
    if (p.r < 0 || p.r >= SIZE || p.c < 0 || p.c >= SIZE) return no('A tile is off the board.')
    if (isOcc(boardBefore[p.r][p.c])) return no('That square is taken.')
  }
  if (new Set(placements.map((p) => `${p.r},${p.c}`)).size !== placements.length) return no('Two tiles on one square.')

  const hasAnyTile = boardBefore.some((row) => row.some(isOcc))
  const board = boardBefore.map((row) => row.slice())
  placements.forEach((p) => (board[p.r][p.c] = p.letter))

  const singleRow = new Set(placements.map((p) => p.r)).size === 1
  const singleCol = new Set(placements.map((p) => p.c)).size === 1
  if (!singleRow && !singleCol) return no('Place tiles in a single row or column.')

  if (!hasAnyTile) {
    const mid = Math.floor(SIZE / 2)
    if (!placements.some((p) => p.r === mid && p.c === mid)) return no('First word must cover the center DW square.')
  } else {
    const touches = placements.some((p) =>
      (p.r > 0 && isOcc(boardBefore[p.r - 1][p.c])) ||
      (p.r + 1 < SIZE && isOcc(boardBefore[p.r + 1][p.c])) ||
      (p.c > 0 && isOcc(boardBefore[p.r][p.c - 1])) ||
      (p.c + 1 < SIZE && isOcc(boardBefore[p.r][p.c + 1])))
    if (!touches) return no('Your move must connect to existing tiles.')
  }

  const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE
  const buildWord = (r: number, c: number, dr: number, dc: number) => {
    while (inside(r - dr, c - dc) && isOcc(board[r - dr][c - dc])) { r -= dr; c -= dc }
    const cells: Array<{ r: number; c: number; letter: string }> = []
    while (inside(r, c) && isOcc(board[r][c])) { cells.push({ r, c, letter: board[r][c] }); r += dr; c += dc }
    return cells
  }

  const placed = new Set(placements.map((p) => `${p.r},${p.c}`))
  const scoreWord = (cells: Array<{ r: number; c: number; letter: string }>) => {
    let sum = 0
    let mult = 1
    for (const cell of cells) {
      let v = POINTS[cell.letter] || 0
      if (placed.has(`${cell.r},${cell.c}`)) {
        const bonus = BONUS[cell.r][cell.c]
        if (bonus === 'DL') v *= 2
        else if (bonus === 'TL') v *= 3
        else if (bonus === 'DW') mult *= 2
        else if (bonus === 'TW') mult *= 3
      }
      sum += v
    }
    return sum * mult
  }

  const { r: r0, c: c0 } = placements[0]
  // One tile alone lies in both a row and a column: its word is the longer way.
  const across = buildWord(r0, c0, 0, 1)
  const down = buildWord(r0, c0, 1, 0)
  const alongRow = placements.length > 1 ? singleRow : across.length >= down.length
  const main = alongRow ? across : down
  if (!placements.every((p) => main.some((cell) => cell.r === p.r && cell.c === p.c))) {
    return no('Tiles must form one contiguous word (no gaps).')
  }
  if (main.length < 2) return no('A word needs at least two letters.')

  let total = scoreWord(main)
  for (const p of placements) {
    const cross = alongRow ? buildWord(p.r, p.c, 1, 0) : buildWord(p.r, p.c, 0, 1)
    if (cross.length > 1) total += scoreWord(cross)
  }
  if (placements.length === 7) total += 50
  return { ok: true, score: total }
}
