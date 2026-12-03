/**
 * Claude for Reading's host: a JSON answer matching a schema, for Books'
 * import of a hand-written reading list. Apart from readingHost so a check
 * script can use it without the rest of janki.
 */
import Anthropic from '@anthropic-ai/sdk'
import type { ReadingHost } from 'reading/server'

let client: Anthropic | null = null

/** A long list comes back as a long answer, so it streams. On a refusal the API tries its fallback model itself. */
export const complete: NonNullable<ReadingHost['complete']> = async ({ system, prompt, schema }) => {
  client ??= new Anthropic({ apiKey: process.env.JANKI_ANTHROPIC_KEY })
  const params = {
    model: 'claude-opus-5-5',
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages: [{ role: 'user' as const, content: prompt }],
    output_config: { effort: 'low' as const, format: { type: 'json_schema' as const, schema } },
  }
  let res
  try {
    res = await client.beta.messages.stream(params).finalMessage()
  } catch (e) {
    // The API's own words ("Your credit balance is too low…"), not its whole JSON.
    if (e instanceof Anthropic.APIError) {
      const said = (e.error as { error?: { message?: string } } | undefined)?.error?.message
      throw new Error(said ?? `the API answered ${e.status}`)
    }
    throw e
  }
  if (res.stop_reason === 'refusal') throw new Error('The model declined to read that list')
  if (res.stop_reason === 'max_tokens') throw new Error('That list is too long to read at once: import it in parts')
  const text = res.content.find((b) => b.type === 'text')
  if (!text || text.type !== 'text') throw new Error('The model returned nothing')
  return JSON.parse(text.text)
}
