import { asUser } from '@/lib/sketch/store'
import { listGallery } from '@/lib/sketch/art'

export async function GET() {
  return asUser(async (uid) => listGallery(uid))
}
