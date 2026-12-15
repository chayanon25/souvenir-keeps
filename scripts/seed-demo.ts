// Seeds clearly fake demo data (categories, rates, 10 demo products, one month of sales, 2 bills)
// into the local D1 that `pnpm dev` uses. Apply migrations first:
//   pnpm wrangler d1 migrations apply souvenir-keeps --local
//   pnpm seed:demo
import { getPlatformProxy } from 'wrangler'
import { getDb } from '../src/worker/db/client'
import { seedBase, seedDemo } from '../src/worker/db/seed'

const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: 'wrangler.jsonc' })
try {
  const db = getDb(proxy.env.DB)
  await seedBase(db)
  await seedDemo(db)
  console.log('Demo data seeded into local D1')
} finally {
  await proxy.dispose()
}
