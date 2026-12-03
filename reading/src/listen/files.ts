/**
 * Uploaded music in the host's bucket, at listen/<uid>/<random>.<ext>.
 *
 * A file goes up in parts of a few megabytes (an S3 multipart upload), so no
 * one request is large: janki's middleware cuts request bodies off at 10 MB,
 * and a FLAC album track is often more. It comes back in ranges, so the
 * browser can seek, and Safari will play it at all.
 */
import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand,
  DeleteObjectCommand, GetObjectCommand, UploadPartCommand,
} from '@aws-sdk/client-s3'
import { nanoid } from 'nanoid'
import { AppError } from '@janki/app-kit/api'
import { readingHost } from '../host'

export const MAX_FILE = 1024 * 1024 * 1024
/** The browser's parts: S3 wants every part but the last to be 5 MB or more. */
export const PART_SIZE = 8 * 1024 * 1024

export const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', wav: 'audio/wav', weba: 'audio/webm', webm: 'audio/webm', aif: 'audio/aiff', aiff: 'audio/aiff', mp4: 'audio/mp4',
}

function bucket() {
  const b = readingHost().bucket
  if (!b) throw new AppError('This janki has no storage for music files; add links instead', 501)
  return b
}

const keyPrefix = (uid: string) => `listen/${uid.replace(/[^A-Za-z0-9_-]/g, '_')}/`

/** A key that is this person's, or a refusal. */
export function ownKey(uid: string, key: unknown): string {
  if (typeof key !== 'string' || !key.startsWith(keyPrefix(uid)) || !/^[A-Za-z0-9_/.-]+$/.test(key) || key.includes('..')) throw new AppError('That upload is not yours', 403)
  return key
}

export function typeFor(name: string, given: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  if (given.startsWith('audio/')) return given
  if (AUDIO_TYPES[ext]) return AUDIO_TYPES[ext]
  throw new AppError(`${name} does not look like music (mp3, m4a, flac, ogg, opus, wav, aac)`)
}

export async function beginUpload(uid: string, name: string, type: string, size: number): Promise<{ key: string; uploadId: string; partSize: number }> {
  if (!Number.isFinite(size) || size <= 0) throw new AppError('That file is empty')
  if (size > MAX_FILE) throw new AppError('Files up to 1 GB')
  const ct = typeFor(name, type)
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase() ?? 'bin'
  const { client, name: Bucket } = bucket()
  const key = `${keyPrefix(uid)}${nanoid()}.${ext}`
  const r = await client.send(new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: ct }))
  if (!r.UploadId) throw new Error('The bucket gave no upload id')
  return { key, uploadId: r.UploadId, partSize: PART_SIZE }
}

export async function uploadPart(uid: string, key: string, uploadId: string, n: number, bytes: Buffer): Promise<{ etag: string }> {
  ownKey(uid, key)
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new AppError('Bad part number')
  if (bytes.length === 0 || bytes.length > PART_SIZE + 1024) throw new AppError('A part must be up to 8 MB')
  const { client, name: Bucket } = bucket()
  const r = await client.send(new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: n, Body: bytes, ContentLength: bytes.length }))
  if (!r.ETag) throw new Error('The bucket gave no ETag')
  return { etag: r.ETag }
}

export async function finishUpload(uid: string, key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<void> {
  ownKey(uid, key)
  if (!parts.length) throw new AppError('Nothing was uploaded')
  const { client, name: Bucket } = bucket()
  await client.send(new CompleteMultipartUploadCommand({
    Bucket, Key: key, UploadId: uploadId,
    MultipartUpload: { Parts: [...parts].sort((a, b) => a.n - b.n).map((p) => ({ PartNumber: p.n, ETag: p.etag })) },
  }))
}

export async function abortUpload(uid: string, key: string, uploadId: string): Promise<void> {
  ownKey(uid, key)
  const { client, name: Bucket } = bucket()
  await client.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId })).catch(() => undefined)
}

export async function removeFile(key: string): Promise<void> {
  const b = readingHost().bucket
  if (b) await b.client.send(new DeleteObjectCommand({ Bucket: b.name, Key: key })).catch(() => undefined)
}

/** The file, whole or the range asked for: 206 with Content-Range, as audio elements want. */
export async function fileResponse(key: string, type: string | null, size: number | null, range: string | null): Promise<Response> {
  const { client, name: Bucket } = bucket()
  let want: string | undefined
  let start = 0
  let end = size != null ? size - 1 : 0
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (m && size != null && size > 0) {
    if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); end = size - 1 }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1) }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    want = `bytes=${start}-${end}`
  }
  const obj = await client.send(new GetObjectCommand({ Bucket, Key: key, Range: want })).catch(() => null)
  if (!obj?.Body) throw new AppError('That file is gone from storage', 404)
  const headers: Record<string, string> = {
    'Content-Type': type ?? obj.ContentType ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  }
  if (obj.ContentLength != null) headers['Content-Length'] = String(obj.ContentLength)
  if (want) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  return new Response(obj.Body.transformToWebStream(), { status: want ? 206 : 200, headers })
}
