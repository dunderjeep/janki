import { redirect } from 'next/navigation'

/** The old address of a project's page; every project now has one page, /project/<id>. */
export default async function OldProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/project/${encodeURIComponent(id)}`)
}
