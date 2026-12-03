/**
 * THINKi's stages and tools: Edward de Bono's TO / LO / PO / SO / GO, with the
 * CoRT tools, the six hats and the six action shoes placed on the step where
 * they do their work. Both the server and the page read this file.
 *
 * The pipe widens and narrows: TO is one aim, LO and PO open it out (expand,
 * recombine), SO closes it down to what you choose, GO is what you do.
 */

export type Stage = 'TO' | 'LO' | 'PO' | 'SO' | 'GO'
export const STAGES: Stage[] = ['TO', 'LO', 'PO', 'SO', 'GO']
/** A thought's place: in the hopper (not yet thought about), on a step, or through. */
export type Place = 'IN' | Stage | 'DONE'

export type StageInfo = {
  stage: Stage
  /** De Bono's question for the step. */
  question: string
  /** What the step does to the thinking. */
  shape: 'focus' | 'expand' | 'contract' | 'act'
  /** The cover's colour for the step: red, white, green, yellow, blue. */
  dot: string
  what: string
}

export const STAGE_INFO: Record<Stage, StageInfo> = {
  TO: { stage: 'TO', question: 'Where am I going?', shape: 'focus', dot: 'bg-red-600', what: 'The aim. What do I want to end up with?' },
  LO: { stage: 'LO', question: 'What is there?', shape: 'expand', dot: 'bg-white ring-1 ring-gray-400', what: 'Look around. Facts, factors, other views, what follows.' },
  PO: { stage: 'PO', question: 'What could be?', shape: 'expand', dot: 'bg-green-600', what: 'Possibilities. Provoke, jump in at random, find alternatives.' },
  SO: { stage: 'SO', question: 'What does it come to?', shape: 'contract', dot: 'bg-yellow-400', what: 'So what. Weigh it up and choose. Tick what you keep.' },
  GO: { stage: 'GO', question: 'What happens next?', shape: 'act', dot: 'bg-blue-600', what: 'The action. Each one goes to Next as a task.' },
}

export type Tool = {
  /** Written in front of an item in org: "CAF: money comes first". */
  code: string
  name: string
  /** The question the tool asks you. */
  prompt: string
  stage: Stage
  /** A hat or shoe colour, for the dot. */
  dot?: string
  /** Where it comes from: CoRT, Six Hats, Six Shoes, Lateral. */
  from: string
}

export const TOOLS: Tool[] = [
  // TO: aim
  { code: 'AGO', name: 'Aims, Goals, Objectives', stage: 'TO', from: 'CoRT 1', prompt: 'What exactly am I trying to achieve?' },
  { code: 'FOCUS', name: 'Purpose focus', stage: 'TO', from: 'Lateral', prompt: 'Put it as one question: "How can I …?" or "Should I …?"' },
  { code: 'END', name: 'End point', stage: 'TO', from: 'TLC', prompt: 'How will I know I am done? What would the answer look like?' },
  { code: 'BLUE', name: 'Blue hat', stage: 'TO', from: 'Six Hats', dot: 'bg-blue-600', prompt: 'What thinking does this need, and in what order?' },

  // LO: look around
  { code: 'CAF', name: 'Consider All Factors', stage: 'LO', from: 'CoRT 1', prompt: 'What factors are there? List the ones you would usually miss.' },
  { code: 'OPV', name: 'Other People’s Views', stage: 'LO', from: 'CoRT 1', prompt: 'Who else is affected, and how do they see it?' },
  { code: 'C&S', name: 'Consequence & Sequel', stage: 'LO', from: 'CoRT 1', prompt: 'What follows? Right away, in a year, in five years?' },
  { code: 'WHITE', name: 'White hat', stage: 'LO', from: 'Six Hats', dot: 'bg-white ring-1 ring-gray-400', prompt: 'What do I know? What do I need to find out?' },
  { code: 'RED', name: 'Red hat', stage: 'LO', from: 'Six Hats', dot: 'bg-red-600', prompt: 'What do I feel about it, without reasons?' },

  // PO: possibilities
  { code: 'PO', name: 'Provocation', stage: 'PO', from: 'Lateral', prompt: 'Po … reverse it, exaggerate it, drop something taken for granted, or wish.' },
  { code: 'RANDOM', name: 'Random entry', stage: 'PO', from: 'Lateral', prompt: 'Take the random word. What does it suggest about the problem?' },
  { code: 'APC', name: 'Alternatives, Possibilities, Choices', stage: 'PO', from: 'CoRT 1', prompt: 'What else could be done? Another way, and another.' },
  { code: 'FAN', name: 'Concept fan', stage: 'PO', from: 'Lateral', prompt: 'Step back to the concept behind an idea. What other ideas serve it?' },
  { code: 'MOVE', name: 'Movement', stage: 'PO', from: 'Lateral', prompt: 'From a provocation: what principle can I extract? What is good in it?' },
  { code: 'GREEN', name: 'Green hat', stage: 'PO', from: 'Six Hats', dot: 'bg-green-600', prompt: 'New ideas. No judging yet.' },

  // SO: so what
  { code: 'PLUS', name: 'PMI: Plus', stage: 'SO', from: 'CoRT 1', prompt: 'What is good about it?' },
  { code: 'MINUS', name: 'PMI: Minus', stage: 'SO', from: 'CoRT 1', prompt: 'What is bad about it?' },
  { code: 'INTEREST', name: 'PMI: Interesting', stage: 'SO', from: 'CoRT 1', prompt: 'What is neither, but worth noticing?' },
  { code: 'FIP', name: 'First Important Priorities', stage: 'SO', from: 'CoRT 1', prompt: 'Of all of it, what matters most?' },
  { code: 'YELLOW', name: 'Yellow hat', stage: 'SO', from: 'Six Hats', dot: 'bg-yellow-400', prompt: 'Why would this work? Where is the value?' },
  { code: 'BLACK', name: 'Black hat', stage: 'SO', from: 'Six Hats', dot: 'bg-gray-900', prompt: 'Why might it not work? What is the risk?' },
  { code: 'CHOICE', name: 'Conclusion', stage: 'SO', from: 'TLC', prompt: 'So: what do I conclude?' },

  // GO: action, and how to go about it
  { code: 'ACTION', name: 'Next action', stage: 'GO', from: 'TLC', prompt: 'The next physical thing to do.' },
  { code: 'NAVY', name: 'Navy formal shoes', stage: 'GO', from: 'Six Shoes', dot: 'bg-blue-900', prompt: 'Routine: follow the procedure.' },
  { code: 'GREY', name: 'Grey sneakers', stage: 'GO', from: 'Six Shoes', dot: 'bg-gray-400', prompt: 'Find out: gather information quietly.' },
  { code: 'BROWN', name: 'Brown brogues', stage: 'GO', from: 'Six Shoes', dot: 'bg-amber-800', prompt: 'Practical: do what works, here and now.' },
  { code: 'ORANGE', name: 'Orange gumboots', stage: 'GO', from: 'Six Shoes', dot: 'bg-orange-500', prompt: 'Emergency: act fast, safety first.' },
  { code: 'PINK', name: 'Pink slippers', stage: 'GO', from: 'Six Shoes', dot: 'bg-pink-300', prompt: 'Care: mind the people in it.' },
  { code: 'PURPLE', name: 'Purple riding boots', stage: 'GO', from: 'Six Shoes', dot: 'bg-purple-700', prompt: 'Authority: act from your role.' },
]

export const TOOL_BY_CODE: Record<string, Tool> = Object.fromEntries(TOOLS.map((t) => [t.code, t]))
export const toolsFor = (s: Stage) => TOOLS.filter((t) => t.stage === s)

/** Plain, concrete words for random entry (de Bono's advice: nouns you can picture). */
export const RANDOM_WORDS = (
  'anchor apple bridge brick bucket button cactus candle carpet cheese chimney clock cloud coin compass cork crown ' +
  'desert diary door drum egg elevator envelope feather fence ferry fire flag flute fork fountain frog garden ' +
  'glove glue hammer harbour hat hinge honey horse ice island jacket jar kettle key kite ladder lamp leaf lemon ' +
  'letterbox lighthouse lock magnet map market mask mirror moon motor mountain nail needle nest net ocean onion ' +
  'orchestra oven paint parachute passport pencil pepper piano pillow pipe pocket post queue radio rain recipe ' +
  'ribbon river road rope sail salt sandwich saw school scissors seed shadow shelf shoe sieve skate snow soap ' +
  'spider sponge spoon stairs stamp station string sugar suitcase sun swing table tent ticket tide toast tooth ' +
  'torch tower train tree tunnel umbrella valley violin wall wallet watch wave wheel whistle window wire wool zip'
).split(' ')

export function randomWord(not?: string): string {
  let w = not
  while (w === not) w = RANDOM_WORDS[Math.floor(Math.random() * RANDOM_WORDS.length)]
  return w!
}

/** The ways to make a PO, for the Provocation tool's helper. */
export const PO_KINDS = [
  { kind: 'Reverse', hint: 'Turn it round: Po, the customer pays us to …' },
  { kind: 'Exaggerate', hint: 'Make it far bigger or smaller: Po, it takes one second / one year.' },
  { kind: 'Escape', hint: 'Drop something always true: Po, there is no …' },
  { kind: 'Wishful', hint: 'Po, it would be lovely if …' },
  { kind: 'Distort', hint: 'Change the order or who does what: Po, the … does the …' },
]

/**
 * A capture that starts "Po:" goes to THINKi's hopper instead of Next's inbox.
 * Returns the thought without its "Po:", or null for an ordinary capture.
 */
export function poCapture(title: string): string | null {
  const m = /^\s*po:\s*(\S[\s\S]*)$/i.exec(title)
  return m ? m[1].trim() : null
}

// ── One item, as an org list line ──────────────────────────────────────────

/** An item on a step: "- [ ] CAF: money comes first", "- [X] RANDOM(kite): let it fly on its own". */
export type Item = { kept: boolean; tool: string | null; word: string | null; text: string }

const LINE = /^- \[( |X|x)\] (?:([A-Z&]{2,8})(?:\(([^)\n]{1,40})\))?: )?(.*)$/

export function parseItem(line: string): Item | null {
  const m = LINE.exec(line.trim())
  if (!m) return null
  return { kept: m[1] !== ' ', tool: m[2] ?? null, word: m[3] ?? null, text: m[4].trim() }
}

export function itemLine(i: Item): string {
  const tool = i.tool ? `${i.tool}${i.word ? `(${i.word})` : ''}: ` : ''
  return `- [${i.kept ? 'X' : ' '}] ${tool}${i.text}`
}

export function nextStage(p: Place): Place {
  if (p === 'IN') return 'TO'
  if (p === 'DONE') return 'DONE'
  const i = STAGES.indexOf(p)
  return i === STAGES.length - 1 ? 'DONE' : STAGES[i + 1]
}
