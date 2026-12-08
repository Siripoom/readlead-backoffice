export const dynamic = 'force-dynamic'

import { authorizeMember, creatorApiError, privateJson } from '@/lib/creator-api'
import { recordReadingProgress } from '@/lib/db/member-account'

export async function POST(request: Request) {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  const body = await request.json().catch(() => ({})) as { workId?: unknown; episodeNumber?: unknown; episodeId?: unknown }
  if (typeof body.workId !== 'string' || !body.workId) return privateJson({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return privateJson({ progress: await recordReadingProgress(auth.user.id, body.workId, Number(body.episodeNumber), typeof body.episodeId === 'string' ? body.episodeId : undefined) })
  } catch (error) { return creatorApiError(error) }
}
