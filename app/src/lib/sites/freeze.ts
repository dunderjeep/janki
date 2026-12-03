/**
 * The copy of a picture that goes to a website (WRITING-AND-PINS.md). Photos
 * are re-encoded, which drops all metadata (no EXIF, no GPS, no camera, no
 * ICC profile: colours are turned into sRGB), turned upright, and made at
 * most 2000 px on the long side. GIFs are kept byte for byte up to 8 MB, and
 * refused past that. An animated WebP is re-encoded as an animated WebP.
 */
import sharp from 'sharp'
import type { FrozenExt } from '@/db/schema/sites'
import { sniffImageType } from '@/lib/porcupin/images'

export const MAX_SIDE = 2000
export const MAX_GIF_BYTES = 8 * 1024 * 1024
const PIXEL_LIMIT = 268_402_689

/** A refusal meant for the person. */
export class FreezeError extends Error {}

export interface Frozen {
  bytes: Buffer
  ext: FrozenExt
  width: number
  height: number
  animated: boolean
}

export const CONTENT_TYPE: Record<FrozenExt, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

const mb = (n: number) => (n / 1024 / 1024).toFixed(1)

/**
 * `keepPng`: a PNG stays a PNG even without transparency, as Porcupin keeps
 * its originals (line art and screenshots blur as JPEG). The page's blocks use it.
 */
export async function freezeImage(input: Buffer, what = 'The image', { keepPng = false }: { keepPng?: boolean } = {}): Promise<Frozen> {
  const type = sniffImageType(input)
  if (!type) throw new FreezeError(`${what} is not a JPEG, PNG, GIF, WebP or AVIF image`)
  if (type === 'image/gif' && input.length > MAX_GIF_BYTES) {
    throw new FreezeError(`${what} is a ${mb(input.length)} MB GIF; GIFs are published as they are, so they can be at most 8 MB`)
  }
  let meta: sharp.Metadata
  try {
    meta = await sharp(input, { animated: true, limitInputPixels: PIXEL_LIMIT }).metadata()
  } catch {
    throw new FreezeError(`${what} could not be read`)
  }
  const animated = (meta.pages ?? 1) > 1
  const width = meta.width ?? 0
  const height = meta.pageHeight ?? meta.height ?? 0

  if (type === 'image/gif') {
    if (!width || !height) throw new FreezeError(`${what} could not be read`)
    return { bytes: input, ext: 'gif', width, height, animated }
  }

  const fit = { width: MAX_SIDE, height: MAX_SIDE, fit: 'inside' as const, withoutEnlargement: true }
  try {
    if (animated && type === 'image/webp') {
      const { data, info } = await sharp(input, { animated: true, limitInputPixels: PIXEL_LIMIT })
        .resize(fit)
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true })
      if (data.length > MAX_GIF_BYTES) throw new FreezeError(`${what} is an animated WebP of ${mb(data.length)} MB; at most 8 MB can be published`)
      return { bytes: data, ext: 'webp', width: info.width, height: info.pageHeight ?? info.height, animated: true }
    }
    const png = (!!meta.hasAlpha && type !== 'image/jpeg') || (keepPng && type === 'image/png')
    const img = sharp(input, { animated: false, limitInputPixels: PIXEL_LIMIT }).rotate().resize(fit)
    const { data, info } = await (png ? img.png({ compressionLevel: 9 }) : img.jpeg({ quality: 85, mozjpeg: true })).toBuffer({
      resolveWithObject: true,
    })
    return { bytes: data, ext: png ? 'png' : 'jpg', width: info.width, height: info.height, animated: false }
  } catch (err) {
    if (err instanceof FreezeError) throw err
    throw new FreezeError(`${what} could not be read`)
  }
}
