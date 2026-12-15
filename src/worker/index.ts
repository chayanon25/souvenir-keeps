import { Hono } from 'hono'
import { appName } from '../domain/health'
import { monthlyPnl } from '../domain/pnl'
import { min } from 'drizzle-orm'
import { getDb } from './db/client'
import { dailyReports } from './db/schema'
import { loadMonthInput } from './db/seed'

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  BACKUPS: R2Bucket
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}-01T00:00:00Z`)
  for (let m = from; m <= to; d.setUTCMonth(d.getUTCMonth() + 1), m = d.toISOString().slice(0, 7)) out.push(m)
  return out
}

const app = new Hono<{ Bindings: Env }>()
  .get('/api/health', (c) => c.json({ ok: true, name: appName() }))
  .get('/api/months', async (c) => {
    const to = c.req.query('to') ?? ''
    if (!MONTH_RE.test(to)) return c.json({ error: 'to must be YYYY-MM' }, 400)
    const db = getDb(c.env.DB)
    const [first] = await db.select({ d: min(dailyReports.businessDate) }).from(dailyReports)
    if (!first?.d) return c.json([])
    // shortcut: one query set per month, fine for a few years of months; aggregate in SQL if it gets slow
    const months = await Promise.all(monthsBetween(first.d.slice(0, 7), to).map(async (m) => monthlyPnl(await loadMonthInput(db, m))))
    return c.json(months.map(({ month, sales, profit, beforePurchases }) => ({ month, sales, profit, beforePurchases })))
  })
  .get('/api/months/:month', async (c) => {
    const month = c.req.param('month')
    if (!MONTH_RE.test(month)) return c.json({ error: 'month must be YYYY-MM' }, 400)
    const input = await loadMonthInput(getDb(c.env.DB), month)
    try {
      return c.json(monthlyPnl(input))
    } catch {
      // rateFor throws for months before any rate exists; DB errors above stay 500 and are not echoed
      return c.json({ error: `ยังไม่มีอัตราค่าเช่า/ค่าจ้างสำหรับเดือน ${month}` }, 400)
    }
  })

export type AppType = typeof app
export default app
