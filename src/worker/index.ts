import { Hono } from 'hono'
import { appName } from '../domain/health'
import { monthlyPnl } from '../domain/pnl'
import { getDb } from './db/client'
import { loadMonthInput } from './db/seed'

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  BACKUPS: R2Bucket
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const app = new Hono<{ Bindings: Env }>()
  .get('/api/health', (c) => c.json({ ok: true, name: appName() }))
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
