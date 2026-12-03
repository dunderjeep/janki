/**
 * janki as DunderJeep's host: janki's Postgres, its signed-in user, names
 * from the account, and Claude for generating Leopardy boards.
 *
 * DUNDERJEEP_NO_GENERATE=1 leaves board generation out (a public demo where
 * visitors must not spend money on the model); the Generate button then hides.
 * Imported for its side effect by the DunderJeep pages and API route.
 */
import Anthropic from '@anthropic-ai/sdk'
import { eq } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { authUsers } from '@/db/schema/auth'
import { setDunderjeepHost, type Complete, type DunderjeepDb } from 'dunderjeep/server'

let client: Anthropic | null = null

const complete: Complete = async ({ system, prompt, schema }) => {
  client ??= new Anthropic({ apiKey: process.env.JANKI_ANTHROPIC_KEY })
  const res = await client.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content: prompt }],
    // The board comes back as JSON that already matches the schema.
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
  })
  if (res.stop_reason === 'refusal') throw new Error('The model declined to write that board')
  const text = res.content.find((b) => b.type === 'text')
  if (!text || text.type !== 'text') throw new Error('The model returned no board')
  return JSON.parse(text.text)
}

setDunderjeepHost({
  db: db as unknown as DunderjeepDb,
  userId: async () => (await auth())?.user?.id ?? null,
  displayName: async (uid) => {
    const [u] = await db.select({ name: authUsers.name }).from(authUsers).where(eq(authUsers.id, uid))
    return u?.name ?? null
  },
  ...(process.env.DUNDERJEEP_NO_GENERATE === '1' || !process.env.JANKI_ANTHROPIC_KEY ? {} : { complete }),
})
