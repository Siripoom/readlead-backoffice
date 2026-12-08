export const dynamic = 'force-dynamic'

import { authorizeMember, creatorApiError, privateJson } from '@/lib/creator-api'
import { getMemberDashboard } from '@/lib/db/member-account'

export async function GET() {
  const auth = await authorizeMember(); if (!auth.ok) return auth.response
  try { return privateJson(await getMemberDashboard(auth.user.id)) } catch (error) { return creatorApiError(error) }
}
