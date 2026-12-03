/**
 * /media/<key>: janki-media objects (card images and audio), served by janki.
 *
 * On the laptop the browser loads them straight from MinIO's public bucket. On
 * Railway MinIO is only on the private network, so MEDIA_PUBLIC_BASE=/media
 * and they come through here, behind the sign-in like the cards they belong to.
 */
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { auth } from '@/auth'
import { s3, MEDIA_BUCKET } from '@/lib/storage'

export const dynamic = 'force-dynamic'

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/

const notFound = () => new Response('Not found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } })

export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const session = await auth()
  if (!session?.user?.id) return new Response('Sign in first\n', { status: 401 })
  const { key } = await params
  // Each segment as routed (already decoded once): no '..', no slashes smuggled in, no dotfiles.
  if (!key?.length || key.length > 6 || !key.every((s) => SEGMENT.test(s))) return notFound()
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: MEDIA_BUCKET, Key: key.join('/') }))
    if (!obj.Body) return notFound()
    return new Response(obj.Body.transformToWebStream(), {
      headers: {
        'Content-Type': obj.ContentType ?? 'application/octet-stream',
        ...(obj.ContentLength != null ? { 'Content-Length': String(obj.ContentLength) } : {}),
        // Keys are random and never reused, so a copy never goes stale.
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return notFound()
  }
}
