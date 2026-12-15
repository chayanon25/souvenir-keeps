import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { historyToSql } from '@/worker/import/toSql'

describe('GET /api/months/:month', () => {
  it('returns the monthly P&L from D1', async () => {
    await seedBase(getDb(env.DB))
    const sql = historyToSql([{ month: '2026-11', days: [{ date: '2026-11-01', status: 'confirmed', sales: 1000 }, { date: '2026-11-02', status: 'confirmed', sales: 300 }], bills: [] }], [], [])
    await env.DB.batch(sql.split(';\n').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)))
    const res = await SELF.fetch('https://x/api/months/2026-11')
    expect(res.status).toBe(200)
    const body = await res.json<{ sales: number; profit: number; daily: { negativeDays: number } }>()
    expect(body.sales).toBe(1300)
    expect(body.profit).toBe(1300 - 800 - 15000)
    expect(body.daily.negativeDays).toBe(1)
  })

  it('rejects a bad month', async () => {
    expect((await SELF.fetch('https://x/api/months/2026-13')).status).toBe(400)
    expect((await SELF.fetch('https://x/api/months/abc')).status).toBe(400)
  })
})
