import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { categories, rateSettings } from '@/worker/db/schema'
import { DEMO_MONTH, loadMonthInput, seedBase, seedDemo } from '@/worker/db/seed'
import { monthlyPnl } from '@/domain/pnl'

describe('seed', () => {
  it('seedBase is idempotent', async () => {
    const db = getDb(env.DB)
    await seedBase(db)
    await seedBase(db)
    expect(await db.$count(categories)).toBe(14)
    expect(await db.$count(rateSettings)).toBe(4)
  })

  it('seedDemo gives a month the P&L can compute', async () => {
    const db = getDb(env.DB)
    await seedBase(db)
    await seedDemo(db)
    const pnl = monthlyPnl(await loadMonthInput(db, DEMO_MONTH))
    expect(pnl.daily.openDays).toBeGreaterThan(20)
    expect(pnl.purchases).toBeGreaterThan(0)
    expect(pnl.rent).toBe(15000)
  })
})
