export const dynamic = 'force-dynamic'

import { authorizeMember, creatorApiError, privateJson } from '@/lib/creator-api'
import { listMemberShelf, removeFromShelf } from '@/lib/db/member-account'

export async function GET() {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  try { return privateJson({ items: await listMemberShelf(auth.user.id) }) } catch (error) { return creatorApiError(error) }
}

export async function DELETE(request: Request) {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({})) as { workId?: unknown }
  if (typeof body.workId !== 'string' || !body.workId) return privateJson({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try { return privateJson(await removeFromShelf(auth.user.id, body.workId)) } catch (error) { return creatorApiError(error) }
}
