import { NextRequest } from 'next/server'
import { asUser, createDrawing, listDrawings } from '@/lib/sketch/store'

export async function GET() {
  return asUser(async (uid) => listDrawings(uid))
}

export async function POST(req: NextRequest) {
  return asUser(async (uid) => createDrawing(uid, (await req.json().catch(() => ({}))).title))
}
