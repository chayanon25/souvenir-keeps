import { Hono } from 'hono'
import { appName } from '../domain/health'
import { monthlyPnl } from '../domain/pnl'
import { and, eq, inArray, min } from 'drizzle-orm'
import { verifyAccessJwt } from './access'
import { getDb } from './db/client'
import { dailyReports, expenses, purchaseBills, saleLines } from './db/schema'
import { loadMonthInput } from './db/seed'
import { IMPORT_NOTE } from './import/toSql'

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  BACKUPS: R2Bucket
  /** https://<team>.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  /** Local dev and tests only (.dev.vars); never set in production */
  DEV_NO_AUTH?: string
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
/** Marks sale lines typed in on the website as a day total, so a later save replaces only them */
const WEB_NOTE = 'ยอดรวมที่เจ้าของกรอกในเว็บ'

const isDate = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d)
// Whole baht, capped so a typo of extra zeros is refused
const isBaht = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10_000_000
const isId = (s: string) => /^\d+$/.test(s)
const body = async (c: { req: { json: () => Promise<unknown> } }) => ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}-01T00:00:00Z`)
  for (let m = from; m <= to; d.setUTCMonth(d.getUTCMonth() + 1), m = d.toISOString().slice(0, 7)) out.push(m)
  return out
}

const app = new Hono<{ Bindings: Env }>()
  .get('/api/health', (c) => c.json({ ok: true, name: appName() }))
  .use('/api/*', async (c, next) => {
    if (c.env.DEV_NO_AUTH === 'true') return next()
    const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud } = c.env
    // Fail closed: without Access settings nothing but the health check is served
    if (!team || !aud) return c.json({ error: 'login is not configured' }, 503)
    try {
      await verifyAccessJwt(c.req.header('Cf-Access-Jwt-Assertion'), { team, aud })
    } catch {
      return c.json({ error: 'not signed in' }, 401)
    }
    return next()
  })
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

  .get('/api/months/:month/entries', async (c) => {
    const month = c.req.param('month')
    if (!MONTH_RE.test(month)) return c.json({ error: 'month must be YYYY-MM' }, 400)
    const db = getDb(c.env.DB)
    const bills = await db.select().from(purchaseBills).where(eq(purchaseBills.paidMonth, month)).orderBy(purchaseBills.billDate)
    const other = await db.select().from(expenses).where(and(eq(expenses.month, month), eq(expenses.category, 'other'))).orderBy(expenses.date)
    return c.json({
      bills: bills.map(({ id, billDate, vendor, total, hasReceipt }) => ({ id, date: billDate, vendor, total, hasReceipt })),
      expenses: other.map(({ id, date, amount, note }) => ({ id, date, amount, note })),
    })
  })
  .put('/api/days/:date', async (c) => {
    const date = c.req.param('date')
    const { sales } = await body(c)
    if (!isDate(date) || !isBaht(sales)) return c.json({ error: 'ต้องเป็นวันที่จริงและยอดเป็นจำนวนเต็มบาท 0 ขึ้นไป' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db
      .insert(dailyReports)
      .values({ businessDate: date, status: 'confirmed', writtenTotal: sales, confirmedAt: Date.now(), confirmedBy: 'owner' })
      .onConflictDoUpdate({ target: dailyReports.businessDate, set: { status: 'confirmed', writtenTotal: sales, confirmedAt: Date.now(), confirmedBy: 'owner' } })
      .returning({ id: dailyReports.id })
    await db.batch([
      db.delete(saleLines).where(and(eq(saleLines.report, report!.id), inArray(saleLines.rawText, [WEB_NOTE, IMPORT_NOTE]))),
      db.insert(saleLines).values({ report: report!.id, rawText: WEB_NOTE, qty: 1, unitPrice: sales, lineTotal: sales, confidence: 100, resolvedBy: 'owner', needsReview: false }),
    ])
    return c.json({ ok: true })
  })
  .delete('/api/days/:date', async (c) => {
    const date = c.req.param('date')
    if (!isDate(date)) return c.json({ error: 'bad date' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db.select({ id: dailyReports.id }).from(dailyReports).where(eq(dailyReports.businessDate, date))
    if (report) await db.batch([db.delete(saleLines).where(eq(saleLines.report, report.id)), db.delete(dailyReports).where(eq(dailyReports.id, report.id))])
    return c.json({ ok: true })
  })
  .post('/api/bills', async (c) => {
    const { date, vendor, total, hasReceipt } = await body(c)
    if (!isDate(date) || typeof vendor !== 'string' || !vendor.trim() || !isBaht(total)) return c.json({ error: 'ต้องมีวันที่ ร้าน และยอดเป็นจำนวนเต็มบาท' }, 400)
    const [row] = await getDb(c.env.DB)
      .insert(purchaseBills)
      .values({ billDate: date, paidMonth: date.slice(0, 7), vendor: vendor.trim(), total, hasReceipt: hasReceipt !== false, status: 'confirmed' })
      .returning({ id: purchaseBills.id })
    return c.json(row)
  })
  .delete('/api/bills/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    await getDb(c.env.DB).delete(purchaseBills).where(eq(purchaseBills.id, Number(id)))
    return c.json({ ok: true })
  })
  .post('/api/expenses', async (c) => {
    const { date, amount, note } = await body(c)
    if (!isDate(date) || !isBaht(amount)) return c.json({ error: 'ต้องมีวันที่และยอดเป็นจำนวนเต็มบาท' }, 400)
    const [row] = await getDb(c.env.DB)
      .insert(expenses)
      .values({ month: date.slice(0, 7), date, category: 'other', amount, note: typeof note === 'string' && note.trim() ? note.trim() : null })
      .returning({ id: expenses.id })
    return c.json(row)
  })
  .delete('/api/expenses/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    await getDb(c.env.DB).delete(expenses).where(and(eq(expenses.id, Number(id)), eq(expenses.category, 'other')))
    return c.json({ ok: true })
  })

export type AppType = typeof app
export default app
