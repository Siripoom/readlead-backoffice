import 'server-only'
import { OAuth2Client } from 'google-auth-library'
import {
  authenticateSocialMember,
  SocialMemberAuthError,
} from '@/lib/social-member-auth'
import type { VerifiedSocialIdentity } from '@/lib/social-member-auth-resolver'

export { SocialMemberAuthError as GoogleMemberAuthError }

const google = new OAuth2Client()

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedSocialIdentity> {
  const audience = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()
  if (!audience) throw new SocialMemberAuthError(503, 'ระบบเข้าสู่ระบบด้วย Google ยังไม่พร้อมใช้งาน', 'unavailable')
  try {
    const ticket = await google.verifyIdToken({ idToken, audience })
    const claims = ticket.getPayload()
    if (!claims?.sub || !claims.email_verified || !claims.email?.trim()) throw new Error('Missing Google identity')

    const email = claims.email.trim().toLowerCase()
    const name = claims.given_name?.trim() || claims.name?.trim() || email.split('@')[0]
    return {
      providerUid: `google:${claims.sub}`,
      email,
      name: name.slice(0, 100),
      requiresEmailProof: !email.endsWith('@gmail.com') && !claims.hd,
    }
  } catch {
    throw new SocialMemberAuthError(401, 'ข้อมูลยืนยันตัวตนจาก Google ไม่ถูกต้อง', 'invalid-google-token')
  }
}

export function authenticateGoogleMember(identity: VerifiedSocialIdentity, currentUserId: string | null) {
  return authenticateSocialMember('google', identity, currentUserId)
}
