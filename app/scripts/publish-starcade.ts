/**
 * Uploads STARCADE's public web build (~/code/starcade: `tools/web.sh
 * public`) to the storage bucket and makes it the one cliffordcoulter.com/
 * starcade/ plays (lib/sites/starcade.ts).
 *
 *   cd app && railway run --service janki -- npx tsx scripts/publish-starcade.ts [build folder]
 *
 * (railway run gives it the bucket's settings; the folder defaults to
 * ~/code/starcade/build/web-public.)
 *
 * Each file goes to sites/starcade/<build>/<path>, with a gzipped copy
 * beside it (<path>.gz) when that is at least a tenth smaller; <build> is 16
 * hex of a hash of every file, so the same build uploads to the same place.
 * Only then is sites/starcade/current.json written, which is the switch.
 * Builds other than this one and the one before are deleted afterwards.
 *
 * It refuses a folder that is not a public build: one with the Hyggelige
 * Felix names file in its pack, a classic that classic/public.txt doesn't
 * list, or a file of a type the route wouldn't serve.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { STARCADE_KEY, STARCADE_MANIFEST, starcadeCompressible, starcadePath, starcadeType, type StarcadeManifest } from '../src/lib/sites/starcade'
import { MEDIA_BUCKET, s3 } from '../src/lib/storage'

const DIR = process.argv[2] ?? join(homedir(), 'code', 'starcade', 'build', 'web-public')
const PUBLIC_LIST = join(homedir(), 'code', 'starcade', 'classic', 'public.txt')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name.startsWith('.')) return []
    const full = join(dir, name)
    return statSync(full).isDirectory() ? files(full) : [full]
  })
}

function refuse(why: string): never {
  console.error(`REFUSED: ${why}`)
  process.exit(1)
}

async function main() {
  const all = files(DIR)
    .map((full) => ({ full, path: relative(DIR, full).split(sep).join('/') }))
    .filter((f) => !f.path.endsWith('.import'))
    .sort((a, b) => a.path.localeCompare(b.path))
  if (!all.some((f) => f.path === 'index.html') || !all.some((f) => f.path === 'index.wasm')) refuse(`${DIR} is not a web build (no index.html and index.wasm)`)

  // A public build, and nothing of home in it.
  const pck = readFileSync(join(DIR, 'index.pck'))
  for (const home of ['felix/data/home_names.json', 'games/felix/art/logo.png.']) if (pck.includes(home)) refuse(`${home} is in the pack: build it with tools/web.sh public`)
  const listed = new Set(
    readFileSync(PUBLIC_LIST, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^\/[a-z0-9]+\.html$/.test(l))
      .map((l) => l.slice(1)),
  )
  for (const f of all) {
    if (starcadePath(f.path.split('/')) !== f.path) refuse(`${f.path}: not a plain path`)
    if (!starcadeType(f.path)) refuse(`${f.path}: a type the site doesn't serve`)
    const page = /^classic\/([^/]+\.html)$/.exec(f.path)
    if (page && !listed.has(page[1])) refuse(`${f.path} is not in classic/public.txt`)
  }

  const hashes = all.map((f) => ({ ...f, bytes: readFileSync(f.full) })).map((f) => ({ ...f, sha: createHash('sha256').update(f.bytes).digest('hex') }))
  const build = createHash('sha256')
    .update(hashes.map((f) => `${f.path} ${f.sha}`).join('\n'))
    .digest('hex')
    .slice(0, 16)
  console.log(`build ${build}: ${hashes.length} files, ${(hashes.reduce((n, f) => n + f.bytes.length, 0) / 1e6).toFixed(1)} MB`)

  const manifest: StarcadeManifest = { build, publishedAt: new Date().toISOString(), files: {} }
  let sent = 0
  for (const f of hashes) {
    const type = starcadeType(f.path)!
    const key = `${STARCADE_KEY}/${build}/${f.path}`
    await s3.send(new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: key, Body: f.bytes, ContentType: type }))
    sent += f.bytes.length
    manifest.files[f.path] = { type, size: f.bytes.length }
    if (starcadeCompressible(f.path)) {
      const gz = gzipSync(f.bytes, { level: 9 })
      if (gz.length < f.bytes.length * 0.9) {
        await s3.send(new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: `${key}.gz`, Body: gz, ContentType: type, ContentEncoding: 'gzip' }))
        manifest.files[f.path].gz = gz.length
        sent += gz.length
      }
    }
    process.stdout.write(`  ${f.path} ${(f.bytes.length / 1e6).toFixed(2)} MB${manifest.files[f.path].gz ? ` (gz ${(manifest.files[f.path].gz! / 1e6).toFixed(2)})` : ''}\n`)
  }

  // The build before, kept as well (a player halfway through loading it).
  let before: string | null = null
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: STARCADE_MANIFEST }))
    before = (JSON.parse(await obj.Body!.transformToString()) as StarcadeManifest).build
  } catch {
    before = null
  }
  await s3.send(new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: STARCADE_MANIFEST, Body: JSON.stringify(manifest, null, 1), ContentType: 'application/json', CacheControl: 'no-cache' }))
  console.log(`published build ${build} (${(sent / 1e6).toFixed(1)} MB uploaded)`)

  const keep = new Set([build, before].filter(Boolean))
  let token: string | undefined
  const old: string[] = []
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: MEDIA_BUCKET, Prefix: `${STARCADE_KEY}/`, ContinuationToken: token }))
    for (const o of page.Contents ?? []) {
      const m = new RegExp(`^${STARCADE_KEY}/([0-9a-f]{16})/`).exec(o.Key ?? '')
      if (m && !keep.has(m[1])) old.push(o.Key!)
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  for (let i = 0; i < old.length; i += 1000)
    await s3.send(new DeleteObjectsCommand({ Bucket: MEDIA_BUCKET, Delete: { Objects: old.slice(i, i + 1000).map((Key) => ({ Key })) } }))
  if (old.length) console.log(`deleted ${old.length} files of older builds`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
