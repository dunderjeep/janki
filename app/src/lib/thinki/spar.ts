/**
 * Claude as a sparring partner on one tool: "put the black hat on this",
 * "three POs for this". It reads the thought and what is on its steps, and
 * answers with a few short items for you to take or leave. Nothing is written
 * until you add one.
 *
 * Goes through the Claude Code CLI on this machine's claude.ai subscription
 * when that is turned on (locked down as lib/claudeCli.ts describes); otherwise the API with JANKI_ANTHROPIC_KEY.
 */
import Anthropic from '@anthropic-ai/sdk'
import { claudeAsk } from '@/lib/claudeCli'
import { ChainError } from '../chains/errors'
import { listThoughts } from './store'
import { STAGE_INFO, STAGES, TOOL_BY_CODE, type Stage } from './tools'

let client: Anthropic | null = null

const SYSTEM = `You are a thinking partner using Edward de Bono's methods: TO LO PO SO GO (Teach Yourself to Think), the CoRT tools, the Six Thinking Hats and the Six Action Shoes.
You are given one thought someone is working through, what they have written on each step so far, and the one tool they want you to use now.
Use only that tool, the way de Bono describes it. Give a few items they have not already written, each one short (under 25 words), concrete and specific to their situation.
Write plainly, in the person's own register: no preamble, no hedging, no numbering, no restating the tool's name.
For a PO, start each item with "Po," and make it a real provocation, not a sensible idea. For random entry, every item must come from the random word given.
For a next action, write a physical next step someone could do today.`

const SCHEMA = {
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'string' } } },
  required: ['items'],
  additionalProperties: false,
}

export async function spar(did: string, id: string, stage: unknown, tool: unknown, word?: unknown): Promise<{ items: string[] }> {
  if (!(STAGES as unknown[]).includes(stage)) throw new ChainError('Which step?')
  const t = (await listThoughts(did)).find((x) => x.id === id)
  if (!t) throw new ChainError('That thought is no longer there. Reload the page.', 404)
  const k = typeof tool === 'string' ? TOOL_BY_CODE[tool] : undefined
  if (!k || k.stage !== stage) throw new ChainError('Which tool?')
  const w = typeof word === 'string' ? word.trim().slice(0, 40) : ''

  const steps = STAGES.map((s) => {
    const items = t.steps[s].map((x) => `- ${x.kept ? '[kept] ' : ''}${x.tool ? `${x.tool}${x.word ? `(${x.word})` : ''}: ` : ''}${x.text}`)
    return `${s} (${STAGE_INFO[s].question})\n${items.length ? items.join('\n') : '(nothing yet)'}`
  }).join('\n\n')
  const prompt = [
    `The thought: ${t.title}`,
    t.detail ? `More about it:\n${t.detail}` : '',
    `Their steps so far:\n\n${steps}`,
    `Use this tool now, on the ${stage as Stage} step: ${k.name} (${k.from}). ${k.prompt}`,
    k.code === 'RANDOM' && w ? `The random word is: ${w}` : '',
    'Give three to five items.',
  ].filter(Boolean).join('\n\n')

  if (claudeAsk) {
    let answer: unknown
    try {
      answer = await claudeAsk({ model: 'claude-opus-5-5', system: SYSTEM, schema: SCHEMA, content: prompt, what: 'THINKi' })
    } catch (e) {
      throw new ChainError(`Claude could not answer: ${(e as Error).message}`, 502)
    }
    return { items: cleanItems((answer as { items?: unknown })?.items) }
  }
  if (!process.env.JANKI_ANTHROPIC_KEY) throw new ChainError('Claude is not set up here (JANKI_ANTHROPIC_KEY)', 503)
  client ??= new Anthropic({ apiKey: process.env.JANKI_ANTHROPIC_KEY })
  let res
  try {
    // Built apart from the call, as in readingComplete.ts: this SDK version does not type `fallbacks` yet.
    const params = {
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user' as const, content: prompt }],
      output_config: { effort: 'low' as const, format: { type: 'json_schema' as const, schema: SCHEMA } },
    }
    res = await client.beta.messages.stream(params).finalMessage()
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      const said = (e.error as { error?: { message?: string } } | undefined)?.error?.message
      throw new ChainError(`Claude could not answer: ${said ?? `the API answered ${e.status}`}`, 502)
    }
    throw e
  }
  if (res.stop_reason === 'refusal') throw new ChainError('Claude declined that one', 502)
  const text = res.content.find((b) => b.type === 'text')
  if (!text || text.type !== 'text') throw new ChainError('Claude returned nothing', 502)
  return { items: cleanItems(JSON.parse(text.text).items) }
}

function cleanItems(v: unknown): string[] {
  return (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.replace(/[\r\n]+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 6)
}
