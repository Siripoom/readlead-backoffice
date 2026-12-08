export const dynamic = 'force-dynamic'

import { authorizeMember, creatorApiError, privateJson } from '@/lib/creator-api'
import { CreatorStudioError } from '@/lib/db/creator-studio'
import { changeMemberPassword } from '@/lib/db/member-account'

export async function POST(request: Request) {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({})) as { currentPassword?: unknown; nextPassword?: unknown }
  try { return privateJson(await changeMemberPassword(auth.user.id, body.currentPassword, body.nextPassword)) } catch (error) {
    if (error instanceof CreatorStudioError && error.details?.field === 'currentPassword') return privateJson({ error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' }, 403)
    if (error instanceof CreatorStudioError && error.details?.field === 'nextPassword') return privateJson({ error: 'รหัสผ่านใหม่ต้องยาว 8–128 ตัวอักษร' }, 400)
    return creatorApiError(error)
  }
}
