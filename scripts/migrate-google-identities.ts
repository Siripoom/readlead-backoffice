import 'dotenv/config'
import { getFirebaseAdminAuth } from '../lib/firebase-admin'
import { getPrisma } from '../lib/prisma'

async function main() {
  const apply = process.argv.includes('--apply')
  const db = getPrisma()
  try {
    const records = await db.memberAuthIdentity.findMany({
      where: { provider: 'google', NOT: { providerUid: { startsWith: 'google:' } } },
      select: { id: true, providerUid: true },
    })
    let matched = 0
    for (const record of records) {
      const user = await getFirebaseAdminAuth().getUser(record.providerUid)
      const provider = user.providerData.find((entry) => entry.providerId === 'google.com')
      if (!provider?.uid) continue
      matched++
      if (apply) {
        await db.memberAuthIdentity.updateMany({
          where: { id: record.id, providerUid: record.providerUid },
          data: { providerUid: `google:${provider.uid}` },
        })
      }
    }
    console.log({ legacy: records.length, matched, apply })
    if (matched !== records.length) process.exitCode = 1
  } finally {
    await db.$disconnect()
  }
}

void main().catch(() => {
  console.error('Google identity migration failed. Check database and Firebase Admin access.')
  process.exitCode = 1
})
