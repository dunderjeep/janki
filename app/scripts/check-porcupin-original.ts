/**
 * Check of the copy Porcupin keeps as a pin's original (makeOriginal in
 * lib/porcupin/images.ts). Pure: no database, no bucket.
 *
 *   cd app && npx tsx scripts/check-porcupin-original.ts
 */
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { makeOriginal, ORIGINAL_MAX_SIDE } from '@/lib/porcupin/images'

async function noisy(width: number, height: number, channels: 3 | 4) {
  const raw = Buffer.alloc(width * height * channels)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24
  return sharp(raw, { raw: { width, height, channels } })
}

async function main() {
  // A camera-sized photo with GPS in its EXIF, lying on its side (orientation 6).
  const photo = await (await noisy(4000, 3000, 3))
    .jpeg({ quality: 95 })
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Make: 'TestCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '59/1 54/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '10/1 45/1 0/1' } })
    .toBuffer()
  const inMeta = await sharp(photo).metadata()
  assert.ok(inMeta.exif && inMeta.exif.includes(Buffer.from('TestCam')), 'the test photo carries EXIF')
  // The GPS IFD pointer (tag 0x8825), in either byte order.
  assert.ok(inMeta.exif.includes(Buffer.from([0x88, 0x25])) || inMeta.exif.includes(Buffer.from([0x25, 0x88])), 'and GPS')
  assert.equal(inMeta.orientation, 6)

  const out = await makeOriginal(photo, 'image/jpeg')
  const meta = await sharp(out.bytes).metadata()
  assert.equal(out.contentType, 'image/jpeg')
  assert.equal(meta.format, 'jpeg')
  assert.ok(out.bytes.length < photo.length, `stored ${out.bytes.length} bytes, uploaded ${photo.length}`)
  assert.ok(Math.max(meta.width!, meta.height!) <= ORIGINAL_MAX_SIDE)
  // Turned upright: a 4000x3000 picture at orientation 6 stands 1500x2000.
  assert.deepEqual([meta.width, meta.height, out.width, out.height], [1500, 2000, 1500, 2000])
  assert.equal(meta.exif, undefined, 'no EXIF (so no GPS)')
  assert.equal(meta.xmp, undefined)
  assert.equal(meta.icc, undefined)
  assert.equal(meta.orientation, undefined)
  console.log(`ok photo: ${photo.length} -> ${out.bytes.length} bytes, ${meta.width}x${meta.height}, no EXIF`)

  // A small picture is not made bigger.
  const small = await makeOriginal(await (await noisy(300, 200, 3)).jpeg().toBuffer(), 'image/jpeg')
  assert.deepEqual([small.width, small.height], [300, 200])

  // A PNG stays a PNG (line art, screenshots), with or without transparency.
  const alpha = await makeOriginal(await (await noisy(2400, 1200, 4)).png().toBuffer(), 'image/png')
  assert.equal(alpha.contentType, 'image/png')
  assert.equal((await sharp(alpha.bytes).metadata()).hasAlpha, true)
  assert.deepEqual([alpha.width, alpha.height], [2000, 1000])
  const opaque = await makeOriginal(await (await noisy(800, 600, 3)).png().toBuffer(), 'image/png')
  assert.equal(opaque.contentType, 'image/png')
  const webpPhoto = await makeOriginal(await (await noisy(800, 600, 3)).webp().toBuffer(), 'image/webp')
  assert.equal(webpPhoto.contentType, 'image/jpeg')
  console.log('ok png: a png stays png; a webp photo becomes jpeg')

  // GIFs, animated or not, and other animations are kept byte for byte.
  const frames = await (await noisy(64, 64 * 3, 4)).raw().toBuffer()
  const raw = { width: 64, height: 64 * 3, channels: 4, pageHeight: 64 } as sharp.CreateRaw
  const animated = await sharp(frames, { raw }).gif({ loop: 0 }).toBuffer()
  assert.equal((await sharp(animated).metadata()).pages, 3, 'the test GIF has three frames')
  const still = await sharp(frames.subarray(0, 64 * 64 * 4), { raw: { width: 64, height: 64, channels: 4 } }).gif().toBuffer()
  for (const g of [animated, still]) {
    const kept = await makeOriginal(g, 'image/gif')
    assert.equal(kept.bytes, g)
    assert.equal(kept.contentType, 'image/gif')
  }
  const webpFrames = await sharp(frames, { raw }).webp({ loop: 0 }).toBuffer()
  if (((await sharp(webpFrames).metadata()).pages ?? 1) > 1) {
    assert.equal((await makeOriginal(webpFrames, 'image/webp')).bytes, webpFrames)
    console.log('ok animated webp kept as is')
  }
  console.log('ok gif kept byte for byte')

  // What sharp cannot read is kept as it came.
  const junk = Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3])
  assert.equal((await makeOriginal(junk, 'image/jpeg')).bytes, junk)
  console.log('all porcupin original checks passed')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
