import 'server-only'
import { OAuth2Client } from 'google-auth-library'
import {
  authenticateSocialMember,
  SocialMemberAuthError,
} from '@/lib/social-member-auth'
import type { VerifiedSocialIdentity } from '@/lib/social-member-auth-resolver'

export { SocialMemberAuthError as GoogleMemberAuthError }

// The standalone Next.js server fails in the default node-fetch HTTPS adapter.
const google = new OAuth2Client({
  transporterOptions: { fetchImplementation: (url, options) => fetch(url, options) },
})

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

function certificateFailureDetails(error: unknown) {
  if (!(error instanceof Error)) return {}

  const failure = error as Error & {
    code?: unknown
    response?: { status?: unknown }
    cause?: { code?: unknown; errors?: { code?: unknown }[] }
  }
  const status = failure.response?.status
  const knownCodes = /^(?:EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENETDOWN|EPROTO|ERR_TLS_CERT_ALTNAME_INVALID|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|UNABLE_TO_VERIFY_LEAF_SIGNATURE)$/
  const nested = Array.isArray(failure.cause?.errors) ? failure.cause.errors : []
  const codes = [failure.code, failure.cause?.code, ...nested.map(item => item?.code)]
  return {
    status: typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined,
    codes: [...new Set(codes.filter(code => typeof code === 'string' && knownCodes.test(code)))],
  }
}

function rejectGoogleToken(reason: string, details = {}): never {
  console.warn('[member-auth] Google ID token rejected', { reason, ...details })
  throw new SocialMemberAuthError(401, 'ข้อมูลยืนยันตัวตนจาก Google ไม่ถูกต้อง', 'invalid-google-token')
}

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedSocialIdentity> {
  const audience = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()
  if (!audience) throw new SocialMemberAuthError(503, 'ระบบเข้าสู่ระบบด้วย Google ยังไม่พร้อมใช้งาน', 'unavailable')
  let ticket
  try {
    ticket = await google.verifyIdToken({ idToken, audience })
  } catch (error) {
    const reason = googleVerificationFailureReason(error)
    rejectGoogleToken(reason, reason === 'certificates_unavailable' ? certificateFailureDetails(error) : undefined)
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
