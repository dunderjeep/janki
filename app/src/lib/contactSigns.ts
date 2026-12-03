/**
 * Star signs from a birthday, just for fun: the western sun sign from the day
 * and month, and the Chinese zodiac (element and animal) from the whole date.
 * The Chinese year starts at the Lunar New Year (late January to mid
 * February), so it comes from the Chinese calendar the browser and Node
 * already carry (Intl's "chinese" calendar), not from the year alone.
 */

export type Sign = { name: string; glyph: string }

/** Each sign with the last day (month, day) it covers, in calendar order. */
const ZODIAC: [string, string, number, number][] = [
  ['Capricorn', '♑', 1, 19], ['Aquarius', '♒', 2, 18], ['Pisces', '♓', 3, 20], ['Aries', '♈', 4, 19],
  ['Taurus', '♉', 5, 20], ['Gemini', '♊', 6, 20], ['Cancer', '♋', 7, 22], ['Leo', '♌', 8, 22],
  ['Virgo', '♍', 9, 22], ['Libra', '♎', 10, 22], ['Scorpio', '♏', 11, 21], ['Sagittarius', '♐', 12, 21],
  ['Capricorn', '♑', 12, 31],
]

export function westernSign(month: number, day: number): Sign {
  const hit = ZODIAC.find(([, , m, d]) => month < m || (month === m && day <= d)) ?? ZODIAC[ZODIAC.length - 1]
  return { name: hit[0], glyph: hit[1] }
}

const ANIMALS: Record<string, [string, string]> = {
  zi: ['Rat', '🐀'], chou: ['Ox', '🐂'], yin: ['Tiger', '🐅'], mao: ['Rabbit', '🐇'], chen: ['Dragon', '🐉'], si: ['Snake', '🐍'],
  wu: ['Horse', '🐎'], wei: ['Goat', '🐐'], shen: ['Monkey', '🐒'], you: ['Rooster', '🐓'], xu: ['Dog', '🐕'], hai: ['Pig', '🐖'],
}
const ELEMENTS: Record<string, string> = {
  jia: 'Wood', yi: 'Wood', bing: 'Fire', ding: 'Fire', wu: 'Earth', ji: 'Earth', geng: 'Metal', xin: 'Metal', ren: 'Water', gui: 'Water',
}
const ORDER = ['zi', 'chou', 'yin', 'mao', 'chen', 'si', 'wu', 'wei', 'shen', 'you', 'xu', 'hai']

/** "Wood Goat" for 12 March 2015; null if the calendar cannot say. */
export function chineseSign(year: number, month: number, day: number): Sign | null {
  const at = new Date(Date.UTC(year, month - 1, day, 12))
  try {
    const name = new Intl.DateTimeFormat('en-u-ca-chinese', { year: 'numeric', timeZone: 'UTC' })
      .formatToParts(at).find((p) => (p.type as string) === 'yearName')?.value
    const [stem, branch] = (name ?? '').split('-')
    const animal = ANIMALS[branch]
    if (animal) return { name: `${ELEMENTS[stem] ? `${ELEMENTS[stem]} ` : ''}${animal[0]}`, glyph: animal[1] }
  } catch { /* no Chinese calendar here */ }
  // Without one, the year alone (right except for birthdays before the Lunar New Year).
  const animal = ANIMALS[ORDER[(((year - 4) % 12) + 12) % 12]]
  return animal ? { name: animal[0], glyph: animal[1] } : null
}
