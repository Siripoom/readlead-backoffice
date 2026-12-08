import { getPrisma } from '@/lib/prisma'
import { CreatorStudioError } from '@/lib/db/creator-studio'
import { ensureDailyTicketGrant, ticketState } from '@/lib/db/creator-interactions'
import { EXP_LEVELS } from '@/lib/exp-rules'
import { hashPassword, verifyPassword } from '@/lib/password'

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000

function bangkokMonth(now = new Date()) {
  const shifted = new Date(now.getTime() + BANGKOK_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth()
  const start = new Date(Date.UTC(year, month, 1) - BANGKOK_OFFSET_MS)
  const end = new Date(Date.UTC(year, month + 1, 1) - BANGKOK_OFFSET_MS)
  return { start, end }
}

function levelOf(exp: number) {
  let index = 0
  EXP_LEVELS.forEach((level, i) => { if (exp >= level.minExp) index = i })
  const current = EXP_LEVELS[index]
  const next = EXP_LEVELS[index + 1]
  return {
    level: current.level,
    title: current.name,
    exp,
    currentLevelExp: current.minExp,
    nextLevelExp: next?.minExp ?? current.minExp,
  }
}

function handleOf(email: string) {
  return email.split('@')[0] ?? ''
}

export async function getMemberDashboard(userId: string) {
  const prisma = getPrisma()
  await ensureDailyTicketGrant(userId, prisma)
  const month = bangkokMonth()
  const [user, coin, exp, tickets, monthlyUsed, followers, following, shelfCount] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, userType: true, writerApplication: { select: { penName: true } } } }),
    prisma.coinAccount.findUnique({ where: { userId }, select: { balance: true } }),
    prisma.expAccount.findUnique({ where: { userId }, select: { balance: true } }),
    ticketState(userId, prisma),
    prisma.ticketLedger.aggregate({ where: { userId, type: 'vote_month', status: 'completed', createdAt: { gte: month.start, lt: month.end } }, _sum: { amount: true } }),
    prisma.creatorFollow.count({ where: { creatorId: userId } }),
    prisma.creatorFollow.count({ where: { followerId: userId } }),
    prisma.workShelf.count({ where: { userId } }),
  ])
  if (!user) throw new CreatorStudioError('NOT_FOUND')
  const usedMonthly = Math.abs(Math.min(0, monthlyUsed._sum.amount ?? 0))
  return {
    profile: {
      id: userId,
      name: user.writerApplication?.penName || user.name,
      handle: handleOf(user.email),
      userType: user.userType,
      ...levelOf(exp?.balance ?? 0),
    },
    coins: coin?.balance ?? 0,
    tickets: {
      daily: { used: tickets.daily.used, total: tickets.daily.allowance, resetsAt: tickets.daily.resetsAt },
      monthly: { used: usedMonthly, total: usedMonthly + tickets.monthly.balance, resetsAt: month.end.toISOString() },
    },
    followers,
    following,
    shelfCount,
  }
}

export async function listMemberShelf(userId: string) {
  const prisma = getPrisma()
  const [shelves, progress] = await Promise.all([
    prisma.workShelf.findMany({
      where: { userId, work: { status: 'published' } },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        work: { select: { id: true, type: true, title: true, category: true, coverObjectKey: true, creator: { select: { name: true, writerApplication: { select: { penName: true } } } } } },
      },
    }),
    prisma.readingProgress.findMany({ where: { userId }, select: { workId: true, episodeId: true, episodeNumber: true, updatedAt: true } }),
  ])
  const progressByWork = new Map(progress.map((item) => [item.workId, item]))
  return shelves.map(({ createdAt, work }) => {
    const read = progressByWork.get(work.id)
    return {
      workId: work.id,
      type: work.type,
      title: work.title,
      category: work.category,
      author: work.creator.writerApplication?.penName || work.creator.name,
      hasCover: Boolean(work.coverObjectKey),
      addedAt: createdAt.toISOString(),
      progress: read ? { episodeId: read.episodeId, episodeNumber: read.episodeNumber, updatedAt: read.updatedAt.toISOString() } : null,
    }
  })
}

export async function removeFromShelf(userId: string, workId: string) {
  const prisma = getPrisma()
  return prisma.$transaction(async (tx) => {
    const removed = await tx.workShelf.deleteMany({ where: { userId, workId } })
    if (removed.count) await tx.creatorWork.update({ where: { id: workId }, data: { shelfCount: { decrement: 1 } } })
    return { removed: removed.count > 0 }
  })
}

export async function recordReadingProgress(userId: string, workId: string, episodeNumber: number, episodeId?: string) {
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 100_000) throw new CreatorStudioError('VALIDATION')
  const prisma = getPrisma()
  const work = await prisma.creatorWork.findUnique({ where: { id: workId }, select: { status: true } })
  if (!work || work.status !== 'published') throw new CreatorStudioError('NOT_FOUND')
  const saved = await prisma.readingProgress.upsert({
    where: { userId_workId: { userId, workId } },
    create: { userId, workId, episodeNumber, episodeId: episodeId ?? null },
    update: { episodeNumber, episodeId: episodeId ?? null },
    select: { workId: true, episodeNumber: true, updatedAt: true },
  })
  return { ...saved, updatedAt: saved.updatedAt.toISOString() }
}

const NOTIFY_KEYS = { updates: 'notifyUpdates', replies: 'notifyReplies', likes: 'notifyLikes', promotions: 'notifyPromotions' } as const
type NotifyKey = keyof typeof NOTIFY_KEYS

export async function getMemberAccount(userId: string) {
  const prisma = getPrisma()
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, passwordHash: true, authIdentities: { select: { provider: true, createdAt: true } } } }),
    prisma.memberProfile.upsert({ where: { userId }, create: { userId }, update: {} }),
  ])
  if (!user) throw new CreatorStudioError('NOT_FOUND')
  return {
    name: user.name,
    email: user.email,
    phone: profile.phone,
    nameChangesLeft: profile.nameChangesLeft,
    hasPassword: Boolean(user.passwordHash),
    passwordChangedAt: profile.passwordChangedAt?.toISOString() ?? null,
    notifications: { updates: profile.notifyUpdates, replies: profile.notifyReplies, likes: profile.notifyLikes, promotions: profile.notifyPromotions },
    providers: user.authIdentities.map((item) => ({ provider: item.provider, connectedAt: item.createdAt.toISOString() })),
  }
}

export async function updateMemberAccount(userId: string, input: { name?: unknown; phone?: unknown; notifications?: unknown }) {
  const prisma = getPrisma()
  const profile = await prisma.memberProfile.upsert({ where: { userId }, create: { userId }, update: {} })
  const profileData: Record<string, unknown> = {}

  if (input.name !== undefined) {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name.length < 2 || name.length > 40) throw new CreatorStudioError('VALIDATION', { field: 'name' })
    if (profile.nameChangesLeft < 1) throw new CreatorStudioError('INVALID_STATE', { field: 'name' })
    await prisma.user.update({ where: { id: userId }, data: { name } })
    profileData.nameChangesLeft = { decrement: 1 }
  }
  if (input.phone !== undefined) {
    const phone = typeof input.phone === 'string' ? input.phone.replace(/[\s-]/g, '') : ''
    if (phone && !/^0\d{8,9}$/.test(phone)) throw new CreatorStudioError('VALIDATION', { field: 'phone' })
    profileData.phone = phone || null
  }
  if (input.notifications && typeof input.notifications === 'object') {
    for (const [key, value] of Object.entries(input.notifications as Record<string, unknown>)) {
      if (key in NOTIFY_KEYS && typeof value === 'boolean') profileData[NOTIFY_KEYS[key as NotifyKey]] = value
    }
  }
  if (Object.keys(profileData).length) await prisma.memberProfile.update({ where: { userId }, data: profileData })
  return getMemberAccount(userId)
}

export async function changeMemberPassword(userId: string, currentPassword: unknown, nextPassword: unknown) {
  if (typeof nextPassword !== 'string' || nextPassword.length < 8 || nextPassword.length > 128) throw new CreatorStudioError('VALIDATION', { field: 'nextPassword' })
  const prisma = getPrisma()
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } })
  if (!user) throw new CreatorStudioError('NOT_FOUND')
  if (user.passwordHash && (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, user.passwordHash))) {
    throw new CreatorStudioError('FORBIDDEN', { field: 'currentPassword' })
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash: hashPassword(nextPassword) } }),
    prisma.memberProfile.upsert({ where: { userId }, create: { userId, passwordChangedAt: new Date() }, update: { passwordChangedAt: new Date() } }),
  ])
  return { ok: true }
}
