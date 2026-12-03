import { NoteWindow } from '@/components/org/NotePanels'

/** A popped-out note: one org note in a window of its own. Links in it open more windows. */
export default async function NotePage({ searchParams }: { searchParams: Promise<{ id?: string; file?: string; rkey?: string }> }) {
  const { id, file, rkey } = await searchParams
  if (!id && !file && !rkey) return <p className="p-6 text-sm text-gray-500">No note named.</p>
  return <NoteWindow target={id ? { id } : file ? { file } : { rkey: rkey! }} />
}
