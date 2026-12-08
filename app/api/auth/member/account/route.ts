export const dynamic = 'force-dynamic'

import { authorizeMember, creatorApiError, privateJson } from '@/lib/creator-api'
import { CreatorStudioError } from '@/lib/db/creator-studio'
import { getMemberAccount, updateMemberAccount } from '@/lib/db/member-account'

export async function GET() {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  try { return privateJson({ account: await getMemberAccount(auth.user.id) }) } catch (error) { return creatorApiError(error) }
}

export async function PATCH(request: Request) {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  try { return privateJson({ account: await updateMemberAccount(auth.user.id, body) }) } catch (error) {
    if (error instanceof CreatorStudioError && error.details?.field === 'name') {
      return privateJson({ error: error.code === 'INVALID_STATE' ? 'ใช้สิทธิ์เปลี่ยนชื่อครบแล้ว' : 'ชื่อผู้ใช้ต้องยาว 2–40 ตัวอักษร' }, error.code === 'INVALID_STATE' ? 409 : 400)
    }
    if (error instanceof CreatorStudioError && error.details?.field === 'phone') return privateJson({ error: 'เบอร์โทรศัพท์ไม่ถูกต้อง' }, 400)
    return creatorApiError(error)
  }
}
