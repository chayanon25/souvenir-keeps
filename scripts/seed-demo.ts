// Seeds clearly fake demo data (categories, rates, 10 demo products, one month of sales, 2 bills)
// into a separate local D1 under .wrangler/demo, so demo rows never mix with real data.
//   pnpm seed:demo
import { getPlatformProxy } from 'wrangler'
import { getDb } from '../src/worker/db/client'
import { seedBase, seedDemo } from '../src/worker/db/seed'

const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: 'wrangler.jsonc', persist: { path: '.wrangler/demo/v3' } })
try {
  const db = getDb(proxy.env.DB)
  await seedBase(db)
  await seedDemo(db)
  console.log('Demo data seeded into .wrangler/demo')
} finally {
  await proxy.dispose()
}
