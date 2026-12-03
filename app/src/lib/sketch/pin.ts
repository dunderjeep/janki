/**
 * Sketch ↔ Porcupin. A drawing put on a board becomes an ordinary Porcupin
 * pin holding a PNG of it, so everything that shows pins (Porcupin, the
 * images in Scatterbrain, Dough's attachments) shows sketches too. The pin's
 * source link is /sketch/<id>, and each save of the drawing re-renders it.
 */
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '@/db'
import { sketchDrawings as drawings } from '@/db/schema/sketch'
import { porcupinPins } from '@/db/schema/porcupin'
import { createPin, pinView, replacePinImage, updatePin } from '@/lib/porcupin/store'
import type { PinView } from '@/lib/porcupin/types'
import { SketchError } from './store'

/** The longest side of a sketch's picture in Porcupin. */
const MAX_SIDE = 2400

export const sketchLink = (id: string) => `/sketch/${id}`
/** Keeps each drawing's pin its own; see createPin's hashSalt. */
const saltFor = (drawingId: string) => `sketch:${drawingId}`

async function render(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 144, limitInputPixels: 268_402_689 })
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

/** The drawing's pin, made the first time; added to `boardId` if given. */
export async function pinSketch(uid: string, id: string, boardId: string | null): Promise<PinView> {
  const [row] = await db.select().from(drawings).where(and(eq(drawings.id, id), eq(drawings.ownerUid, uid)))
  if (!row) throw new SketchError('Not found', 404)
  if (!row.svg) throw new SketchError('Draw something first — an empty sketch has no picture yet')

  if (row.pinId) {
    const [pin] = await db.select({ id: porcupinPins.id }).from(porcupinPins).where(eq(porcupinPins.id, row.pinId))
    if (pin) {
      await replacePinImage(uid, pin.id, await render(row.svg), saltFor(id)).catch(() => {})
      return boardId ? updatePin(uid, pin.id, { addBoard: boardId }) : pinView(uid, pin.id)
    }
  }

  const { pin } = await createPin(uid, {
    filename: `${row.title.replace(/[^\w\- ]+/g, '').trim() || 'Sketch'}.png`,
    bytes: await render(row.svg),
    thumb: null,
    width: null,
    height: null,
    boardId,
    sourceUrl: sketchLink(id),
    title: row.title,
    hashSalt: saltFor(id),
  })
  await db.update(drawings).set({ pinId: pin.id }).where(eq(drawings.id, id))
  return pin
}

/** After a save: bring the drawing's pin, if it has one, up to date. Never throws. */
export async function syncSketchPin(uid: string, drawingId: string, pinId: string, svg: string | null): Promise<void> {
  if (!svg) return
  try {
    await replacePinImage(uid, pinId, await render(svg), saltFor(drawingId))
  } catch (err) {
    console.error('[sketch] could not refresh pin', pinId, err)
  }
}
