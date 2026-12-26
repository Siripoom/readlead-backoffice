import 'server-only'
import { OAuth2Client } from 'google-auth-library'
import {
  authenticateSocialMember,
  SocialMemberAuthError,
} from '@/lib/social-member-auth'
import type { VerifiedSocialIdentity } from '@/lib/social-member-auth-resolver'

export { SocialMemberAuthError as GoogleMemberAuthError }

const google = new OAuth2Client()

function googleVerificationFailureReason(error: unknown) {
  // Library errors can contain the token. Only emit fixed reason codes.
  const message = error instanceof Error ? error.message : ''
  if (message.startsWith('Failed to retrieve verification certificates:')) return 'certificates_unavailable'
  if (message.startsWith('Wrong recipient,')) return 'audience_mismatch'
  if (message.startsWith('Invalid issuer,')) return 'issuer_mismatch'
  if (message.startsWith('Token used too early,')) return 'token_not_yet_valid'
  if (message.startsWith('Token used too late,')) return 'token_expired'
  if (message.startsWith('No pem found for envelope:')) return 'signing_key_not_found'
  if (message.startsWith('Invalid token signature:')) return 'invalid_signature'
  return 'verification_failed'
}

function rejectGoogleToken(reason: string): never {
  console.warn('[member-auth] Google ID token rejected', { reason })
  throw new SocialMemberAuthError(401, 'ข้อมูลยืนยันตัวตนจาก Google ไม่ถูกต้อง', 'invalid-google-token')
}

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedSocialIdentity> {
  const audience = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()
  if (!audience) throw new SocialMemberAuthError(503, 'ระบบเข้าสู่ระบบด้วย Google ยังไม่พร้อมใช้งาน', 'unavailable')
  let ticket
  try {
    ticket = await google.verifyIdToken({ idToken, audience })
  } catch (error) {
    rejectGoogleToken(googleVerificationFailureReason(error))
  }

  const claims = ticket.getPayload()
  if (!claims?.sub || !claims.email?.trim()) rejectGoogleToken('missing_identity')
  if (!claims.email_verified) rejectGoogleToken('email_not_verified')

  const email = claims.email.trim().toLowerCase()
  const name = claims.given_name?.trim() || claims.name?.trim() || email.split('@')[0]
  return {
    providerUid: `google:${claims.sub}`,
    email,
    name: name.slice(0, 100),
    requiresEmailProof: !email.endsWith('@gmail.com') && !claims.hd,
  }
}

export function authenticateGoogleMember(identity: VerifiedSocialIdentity, currentUserId: string | null) {
  return authenticateSocialMember('google', identity, currentUserId)
}
