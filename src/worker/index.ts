import { Hono, type Context } from 'hono'
import { appName } from '../domain/health'
import { monthlyPnl } from '../domain/pnl'
import { CATEGORY_RE, nextCode } from '../domain/codes'
import { completenessOf } from '../domain/product'
import { stockOf, type Move } from '../domain/stock'
import { clashes, type RateKind } from '../domain/rates'
import { and, desc, eq, inArray, isNotNull, like, min } from 'drizzle-orm'
import { verifyAccessJwt } from './access'
import { audit, body, closedSnapshot, CLOSED_ERROR, isBaht, isDate, isId, isMoney, monthClosed, type AppEnv, type Env } from './http'
import { review } from './review'
import { handleEvents, lineApi, verifySignature, type LineEvent } from './line'
import { readerFor, retryReads } from './ai'
import { backup, notifyOwner } from './cron'

const CRON_MORNING_NOTICE = '0 1 * * *' // 08:00 Thai time, after the Mac's night read
const CRON_WEEKLY_BACKUP = '0 20 * * 6' // Sunday 03:00 Thai time
import { getDb } from './db/client'
import { auditLog, billLines, categories, images, monthClosings, dailyReports, expenses, products, purchaseBills, purchaseLines, rateSettings, saleLines, selfMadeCosts, stockCounts, stockMovements, suppliers } from './db/schema'
import { loadMonthInput } from './db/seed'
import { BILL_UNREAD, WEB_NOTE } from './import/toSql'

export type { Env } from './http'

const RATE_KINDS: RateKind[] = ['rent', 'daily_wage', 'card_fee_pct']
const thaiDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10)
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
type Db = ReturnType<typeof getDb>
const categoryExists = async (db: Db, code: string) => (await db.$count(categories, eq(categories.code, code))) > 0
// Codes a product moved away from live on as nicknames, so they count as used too
const usedCodes = async (db: Db, except?: number) =>
  (await db.select({ id: products.id, code: products.code, aliases: products.aliases }).from(products)).filter((p) => p.id !== except).flatMap((p) => [p.code, ...p.aliases])
const CODE_RE = /^[A-Z]{2}-\d{3}$/
const orNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const nextSupplierCode = (taken: string[]) => {
  let n = taken.length + 1
  while (taken.includes(`S${String(n).padStart(2, '0')}`)) n++
  return `S${String(n).padStart(2, '0')}`
}
/** Checks a supplier body; null when it is not valid */
const supplierIn = (b: Record<string, unknown>) => {
  if (typeof b.name !== 'string' || !b.name.trim() || (b.type !== 'wholesale' && b.type !== 'self_made') || (b.code !== undefined && b.code !== null && (typeof b.code !== 'string' || !/^[A-Za-z0-9_-]{1,20}$/.test(b.code.trim())))) return null
  return { code: orNull(b.code), name: b.name.trim(), type: b.type as 'wholesale' | 'self_made', hasBill: b.hasBill !== false, note: orNull(b.note) }
}


function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}-01T00:00:00Z`)
  for (let m = from; m <= to; d.setUTCMonth(d.getUTCMonth() + 1), m = d.toISOString().slice(0, 7)) out.push(m)
  return out
}

export const app = new Hono<AppEnv>()
  .get('/api/health', (c) => c.json({ ok: true, name: appName() }))
  // Outside /api/*: LINE cannot log in through Access, so the signature is the check here
  .post('/line/webhook', async (c) => {
    const { LINE_CHANNEL_SECRET: secret, LINE_CHANNEL_TOKEN: token } = c.env
    if (!secret || !token) return c.json({ error: 'LINE is not configured' }, 503)
    const raw = await c.req.text()
    if (!(await verifySignature(secret, raw, c.req.header('x-line-signature')))) return c.json({ error: 'bad signature' }, 401)
    const events = ((JSON.parse(raw) as { events?: LineEvent[] }).events ?? [])
    const db = getDb(c.env.DB)
    // Answer LINE at once and save afterwards: LINE drops slow webhooks, and a dropped request is cancelled mid-save.
    // Reading is left to the cron; a read can take minutes, past the 30s waitUntil allows.
    c.executionCtx.waitUntil(handleEvents({ db, images: c.env.IMAGES, line: lineApi(token) }, events).catch((err) => console.error('line webhook save failed', err)))
    return c.json({ ok: true })
  })
  .use('/api/*', async (c, next) => {
    if (c.env.DEV_NO_AUTH === 'true') {
      c.set('email', 'dev')
      return next()
    }
    const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud } = c.env
    // Fail closed: without Access settings nothing but the health check is served
    if (!team || !aud) return c.json({ error: 'login is not configured' }, 503)
    try {
      c.set('email', await verifyAccessJwt(c.req.header('Cf-Access-Jwt-Assertion'), { team, aud }))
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
    const months = await Promise.all(monthsBetween(first.d.slice(0, 7), to).map(async (m) => (await closedSnapshot(db, m)) ?? monthlyPnl(await loadMonthInput(db, m))))
    return c.json(months.map(({ month, sales, profit, beforePurchases }) => ({ month, sales, profit, beforePurchases })))
  })
  .get('/api/months/:month', async (c) => {
    const month = c.req.param('month')
    if (!MONTH_RE.test(month)) return c.json({ error: 'month must be YYYY-MM' }, 400)
    const db = getDb(c.env.DB)
    const snap = await closedSnapshot(db, month)
    if (snap) return c.json({ ...snap, closed: true })
    const input = await loadMonthInput(db, month)
    try {
      return c.json({ ...monthlyPnl(input), closed: await monthClosed(db, month) })
    } catch {
      // rateFor throws for months before any rate exists; DB errors above stay 500 and are not echoed
      return c.json({ error: `ยังไม่มีอัตราค่าเช่า/ค่าจ้างสำหรับเดือน ${month}` }, 400)
    }
  })

  .post('/api/months/:month/close', async (c) => {
    const month = c.req.param('month')
    if (!MONTH_RE.test(month)) return c.json({ error: 'month must be YYYY-MM' }, 400)
    const db = getDb(c.env.DB)
    // Nothing may be locked out of the month: every day reviewed, every bill photo confirmed or deleted
    const waitingDays = await db.select({ d: dailyReports.businessDate }).from(dailyReports)
      .where(and(like(dailyReports.businessDate, `${month}-%`), inArray(dailyReports.status, ['received', 'parsed', 'parse_failed', 'pending_review'])))
    const drafts = await db.select({ id: purchaseBills.id }).from(purchaseBills).where(and(eq(purchaseBills.paidMonth, month), eq(purchaseBills.status, 'draft')))
    if (waitingDays.length || drafts.length)
      return c.json({ error: [waitingDays.length && `ยังมีวันรอตรวจ: ${waitingDays.map((w) => w.d).join(', ')}`, drafts.length && `ยังมีบิลร่าง ${drafts.length} ใบ`].filter(Boolean).join(' / ') + ' ปิดเดือนไม่ได้' }, 409)
    let snapshot
    try {
      snapshot = monthlyPnl(await loadMonthInput(db, month))
    } catch {
      return c.json({ error: `ยังไม่มีอัตราค่าเช่า/ค่าจ้างสำหรับเดือน ${month}` }, 400)
    }
    const set = { closedAt: Date.now(), reopenedAt: null, reopenReason: null, snapshot: snapshot as unknown as Record<string, unknown> }
    await db.insert(monthClosings).values({ month, ...set }).onConflictDoUpdate({ target: monthClosings.month, set })
    await audit(db, c.get('email'), 'month_closings', month, 'confirm', null, { profit: snapshot.profit })
    return c.json({ ok: true })
  })
  .post('/api/months/:month/reopen', async (c) => {
    const month = c.req.param('month')
    const { reason } = await body(c)
    if (typeof reason !== 'string' || !reason.trim()) return c.json({ error: 'ต้องบอกเหตุผลที่เปิดเดือน' }, 400)
    const db = getDb(c.env.DB)
    if (!(await monthClosed(db, month))) return c.json({ error: 'เดือนนี้ยังไม่ได้ปิด' }, 409)
    await db.update(monthClosings).set({ reopenedAt: Date.now(), reopenReason: reason.trim() }).where(eq(monthClosings.month, month))
    await audit(db, c.get('email'), 'month_closings', month, 'reopen', null, { reason: reason.trim() })
    return c.json({ ok: true })
  })
  .get('/api/months/:month/entries', async (c) => {
    const month = c.req.param('month')
    if (!MONTH_RE.test(month)) return c.json({ error: 'month must be YYYY-MM' }, 400)
    const db = getDb(c.env.DB)
    const bills = await db.select().from(purchaseBills).where(eq(purchaseBills.paidMonth, month)).orderBy(purchaseBills.billDate)
    const other = await db.select().from(expenses).where(and(eq(expenses.month, month), eq(expenses.category, 'other'))).orderBy(expenses.date)
    const lines = bills.length ? await db.select().from(billLines).where(inArray(billLines.bill, bills.map((b) => b.id))).orderBy(billLines.id) : []
    return c.json({
      bills: bills.map(({ id, billDate, vendor, total, hasReceipt, status, imageIds }) => ({
        id, date: billDate, vendor, total, hasReceipt, status, imageIds,
        lines: lines.filter((l) => l.bill === id).map(({ id, rawText, product, qty, unitCost }) => ({ id, rawText, product, qty, unitCost })),
      })),
      expenses: other.map(({ id, date, amount, note, tag }) => ({ id, date, amount, note, tag })),
    })
  })
  .put('/api/days/:date', async (c) => {
    const date = c.req.param('date')
    const { sales } = await body(c)
    if (!isDate(date) || !isBaht(sales)) return c.json({ error: 'ต้องเป็นวันที่จริงและยอดเป็นจำนวนเต็มบาท 0 ขึ้นไป' }, 400)
    const db = getDb(c.env.DB)
    if (await monthClosed(db, date.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    const [old] = await db.select({ total: dailyReports.writtenTotal }).from(dailyReports).where(eq(dailyReports.businessDate, date))
    const [report] = await db
      .insert(dailyReports)
      .values({ businessDate: date, status: 'confirmed', writtenTotal: sales, confirmedAt: Date.now(), confirmedBy: 'owner' })
      .onConflictDoUpdate({ target: dailyReports.businessDate, set: { status: 'confirmed', writtenTotal: sales, confirmedAt: Date.now(), confirmedBy: 'owner' } })
      .returning({ id: dailyReports.id })
    await db.batch([
      // A total typed by the owner replaces the whole day, including lines the AI read, so nothing is counted twice
      db.delete(saleLines).where(eq(saleLines.report, report!.id)),
      db.insert(saleLines).values({ report: report!.id, rawText: WEB_NOTE, qty: 1, unitPrice: sales, lineTotal: sales, confidence: 100, resolvedBy: 'owner', needsReview: false }),
    ])
    await audit(db, c.get('email'), 'daily_reports', date, old ? 'update' : 'insert', old ? { sales: old.total } : null, { sales })
    return c.json({ ok: true })
  })
  .delete('/api/days/:date', async (c) => {
    const date = c.req.param('date')
    if (!isDate(date)) return c.json({ error: 'bad date' }, 400)
    const db = getDb(c.env.DB)
    if (await monthClosed(db, date.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    const [report] = await db.select({ id: dailyReports.id, total: dailyReports.writtenTotal }).from(dailyReports).where(eq(dailyReports.businessDate, date))
    if (report) {
      await db.batch([db.delete(saleLines).where(eq(saleLines.report, report.id)), db.delete(dailyReports).where(eq(dailyReports.id, report.id))])
      await audit(db, c.get('email'), 'daily_reports', date, 'delete', { sales: report.total }, null)
    }
    return c.json({ ok: true })
  })
  .post('/api/bills', async (c) => {
    const { date, vendor, total, hasReceipt } = await body(c)
    if (!isDate(date) || typeof vendor !== 'string' || !vendor.trim() || !isBaht(total)) return c.json({ error: 'ต้องมีวันที่ ร้าน และยอดเป็นจำนวนเต็มบาท' }, 400)
    const db = getDb(c.env.DB)
    if (await monthClosed(db, date.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    const values = { billDate: date, paidMonth: date.slice(0, 7), vendor: vendor.trim(), total, hasReceipt: hasReceipt !== false, status: 'confirmed' as const }
    const [row] = await db.insert(purchaseBills).values(values).returning({ id: purchaseBills.id })
    await audit(db, c.get('email'), 'purchase_bills', row!.id, 'insert', null, values)
    return c.json(row)
  })
  .post('/api/bills/photo', async (c) => {
    const db = getDb(c.env.DB)
    const up = await storeUpload(c, db)
    if ('error' in up) return c.json({ error: up.error }, up.status)
    const { storagePath, sha, size, today } = up
    // A draft with placeholder fields until Claude reads it on the Mac; drafts never count in profit
    const [bill] = await db.insert(purchaseBills).values({ billDate: today, paidMonth: today.slice(0, 7), vendor: BILL_UNREAD, total: 0, status: 'draft' }).returning({ id: purchaseBills.id })
    const [img] = await db.insert(images).values({ source: 'bill_upload', storagePath, sha256: sha, bytes: size, receivedAt: Date.now(), uploadedBy: c.get('email'), billId: bill!.id }).returning({ id: images.id })
    await db.update(purchaseBills).set({ imageIds: [img!.id] }).where(eq(purchaseBills.id, bill!.id))
    await audit(db, c.get('email'), 'purchase_bills', bill!.id, 'insert', null, { photo: img!.id })
    return c.json({ id: bill!.id, month: today.slice(0, 7) })
  })
  .put('/api/bills/:id', async (c) => {
    const id = c.req.param('id')
    const { date, vendor, total, hasReceipt, lines } = await body(c)
    if (!isId(id) || !isDate(date) || typeof vendor !== 'string' || !vendor.trim() || vendor.trim() === BILL_UNREAD || !isBaht(total)) return c.json({ error: 'ต้องมีวันที่ ร้าน และยอดเป็นจำนวนเต็มบาท' }, 400)
    type LineIn = { rawText: string; product: number | null; qty: number; unitCost: number }
    const isLine = (l: unknown): l is LineIn => {
      const x = l as LineIn
      return !!x && typeof x.rawText === 'string' && (x.product === null || Number.isInteger(x.product)) && Number.isInteger(x.qty) && x.qty > 0 && isBaht(x.unitCost)
    }
    if (lines !== undefined && !(Array.isArray(lines) && lines.every(isLine))) return c.json({ error: 'รายการในบิลไม่ถูกต้อง (จำนวนต้องมากกว่า 0 ทุนเป็นจำนวนเต็มบาท)' }, 400)
    const db = getDb(c.env.DB)
    const wanted = [...new Set(((lines ?? []) as LineIn[]).flatMap((l) => (l.product === null ? [] : [l.product])))]
    const known = wanted.length ? await db.select().from(products).where(inArray(products.id, wanted)) : []
    if (known.length !== wanted.length) return c.json({ error: 'มีรหัสสินค้าที่ไม่มีในระบบ' }, 400)
    const [old] = await db.select().from(purchaseBills).where(eq(purchaseBills.id, Number(id)))
    if (!old) return c.json({ error: 'ไม่พบบิล' }, 404)
    if ((await monthClosed(db, old.paidMonth)) || (await monthClosed(db, date.slice(0, 7)))) return c.json({ error: CLOSED_ERROR }, 409)
    const values = { billDate: date, paidMonth: date.slice(0, 7), vendor: vendor.trim(), total, hasReceipt: hasReceipt !== false, status: 'confirmed' as const }
    await db.update(purchaseBills).set(values).where(eq(purchaseBills.id, Number(id)))
    if (lines !== undefined) {
      await db.delete(billLines).where(eq(billLines.bill, Number(id)))
      for (const l of lines as LineIn[]) await db.insert(billLines).values({ bill: Number(id), product: l.product, rawText: l.rawText.trim() || '-', qty: l.qty, unitCost: l.unitCost })
      // Fill a product's unit cost from its bill only when it has none; owner-set costs stay
      for (const p of known.filter((k) => k.unitCost === null)) {
        const unitCost = (lines as LineIn[]).find((l) => l.product === p.id)!.unitCost
        const facts = { price: p.price, unitCost, supplier: p.supplier }
        await db.update(products).set({ unitCost, costStatus: 'confirmed', completeness: completenessOf(facts) }).where(eq(products.id, p.id))
        await audit(db, c.get('email'), 'products', p.id, 'update', { unitCost: null }, { unitCost, from: `bill ${id}` })
      }
    }
    await audit(db, c.get('email'), 'purchase_bills', id, 'confirm', { vendor: old.vendor, total: old.total, status: old.status }, values)
    return c.json({ ok: true })
  })
  .delete('/api/bills/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [bill] = await db.select({ month: purchaseBills.paidMonth }).from(purchaseBills).where(eq(purchaseBills.id, Number(id)))
    if (bill && (await monthClosed(db, bill.month))) return c.json({ error: CLOSED_ERROR }, 409)
    await db.delete(billLines).where(eq(billLines.bill, Number(id)))
    // Photo bills: drop the image rows first (FK) and their R2 files
    const imgs = await db.delete(images).where(eq(images.billId, Number(id))).returning({ path: images.storagePath })
    if (imgs.length) await c.env.IMAGES.delete(imgs.map((i) => i.path))
    const [gone] = await db.delete(purchaseBills).where(eq(purchaseBills.id, Number(id))).returning()
    if (gone) await audit(db, c.get('email'), 'purchase_bills', id, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .post('/api/expenses', async (c) => {
    const { date, amount, note, tag } = await body(c)
    if (!isDate(date) || !isBaht(amount)) return c.json({ error: 'ต้องมีวันที่และยอดเป็นจำนวนเต็มบาท' }, 400)
    const db = getDb(c.env.DB)
    if (await monthClosed(db, date.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    const values = { month: date.slice(0, 7), date, category: 'other' as const, amount, note: orNull(note), tag: orNull(tag) }
    const [row] = await db.insert(expenses).values(values).returning({ id: expenses.id })
    await audit(db, c.get('email'), 'expenses', row!.id, 'insert', null, values)
    return c.json(row)
  })
  .patch('/api/expenses/:id', async (c) => {
    const id = c.req.param('id')
    const { date, amount, note, tag } = await body(c)
    if (!isId(id) || !isDate(date) || !isBaht(amount)) return c.json({ error: 'ต้องมีวันที่และยอดเป็นจำนวนเต็มบาท' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(expenses).where(and(eq(expenses.id, Number(id)), eq(expenses.category, 'other')))
    if (!old) return c.json({ error: 'ไม่พบรายการ' }, 404)
    if ((await monthClosed(db, old.month)) || (await monthClosed(db, date.slice(0, 7)))) return c.json({ error: CLOSED_ERROR }, 409)
    const [row] = await db.update(expenses).set({ month: date.slice(0, 7), date, amount, note: orNull(note), tag: orNull(tag) }).where(eq(expenses.id, old.id)).returning()
    await audit(db, c.get('email'), 'expenses', id, 'update', old, row)
    return c.json(row)
  })
  .delete('/api/expenses/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [exp] = await db.select({ month: expenses.month }).from(expenses).where(eq(expenses.id, Number(id)))
    if (exp && (await monthClosed(db, exp.month))) return c.json({ error: CLOSED_ERROR }, 409)
    const [gone] = await db.delete(expenses).where(and(eq(expenses.id, Number(id)), eq(expenses.category, 'other'))).returning()
    if (gone) await audit(db, c.get('email'), 'expenses', id, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .post('/api/categories', async (c) => {
    const { code, name } = await body(c)
    if (typeof code !== 'string' || !CATEGORY_RE.test(code) || typeof name !== 'string' || !name.trim())
      return c.json({ error: 'รหัสหมวดต้องเป็นอักษรอังกฤษตัวใหญ่ 2 ตัว และต้องมีชื่อ' }, 400)
    const db = getDb(c.env.DB)
    if (await categoryExists(db, code)) return c.json({ error: `มีหมวด ${code} อยู่แล้ว` }, 409)
    const values = { code, name: name.trim() }
    await db.insert(categories).values(values)
    await audit(db, c.get('email'), 'categories', code, 'insert', null, values)
    return c.json(values)
  })
  .patch('/api/categories/:code', async (c) => {
    const code = c.req.param('code')
    const { name } = await body(c)
    if (typeof name !== 'string' || !name.trim()) return c.json({ error: 'ต้องมีชื่อหมวด' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(categories).where(eq(categories.code, code))
    if (!old) return c.json({ error: 'ไม่พบหมวด' }, 404)
    const [row] = await db.update(categories).set({ name: name.trim() }).where(eq(categories.code, code)).returning()
    await audit(db, c.get('email'), 'categories', code, 'update', old, row)
    return c.json(row)
  })
  .delete('/api/categories/:code', async (c) => {
    const code = c.req.param('code')
    const db = getDb(c.env.DB)
    // Retired products keep their category, so a category any product ever used stays
    if (await db.$count(products, eq(products.category, code))) return c.json({ error: 'ลบไม่ได้ ยังมีสินค้าในหมวดนี้ ย้ายสินค้าไปหมวดอื่นก่อน' }, 409)
    const [gone] = await db.delete(categories).where(eq(categories.code, code)).returning()
    if (gone) await audit(db, c.get('email'), 'categories', code, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .post('/api/suppliers', async (c) => {
    const v = supplierIn(await body(c))
    if (!v) return c.json({ error: 'ต้องมีชื่อ และประเภทเป็นร้านส่งหรือทำเอง' }, 400)
    const db = getDb(c.env.DB)
    const taken = (await db.select({ code: suppliers.code }).from(suppliers)).map((x) => x.code)
    const code = v.code ?? nextSupplierCode(taken)
    if (taken.includes(code)) return c.json({ error: `มีรหัส ${code} อยู่แล้ว` }, 409)
    const values = { ...v, code }
    await db.insert(suppliers).values(values)
    await audit(db, c.get('email'), 'suppliers', code, 'insert', null, values)
    return c.json(values)
  })
  .patch('/api/suppliers/:code', async (c) => {
    const code = c.req.param('code')
    const v = supplierIn(await body(c))
    if (!v) return c.json({ error: 'ต้องมีชื่อ และประเภทเป็นร้านส่งหรือทำเอง' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(suppliers).where(eq(suppliers.code, code))
    if (!old) return c.json({ error: 'ไม่พบแหล่งซื้อ' }, 404)
    // The code is what products point at, so it stays
    const [row] = await db.update(suppliers).set({ name: v.name, type: v.type, hasBill: v.hasBill, note: v.note }).where(eq(suppliers.code, code)).returning()
    await audit(db, c.get('email'), 'suppliers', code, 'update', old, row)
    return c.json(row)
  })
  .delete('/api/suppliers/:code', async (c) => {
    const code = c.req.param('code')
    const db = getDb(c.env.DB)
    if ((await db.$count(products, eq(products.supplier, code))) || (await db.$count(selfMadeCosts, eq(selfMadeCosts.maker, code))))
      return c.json({ error: 'ลบไม่ได้ ยังมีสินค้าที่ใช้แหล่งซื้อนี้ เปลี่ยนแหล่งซื้อของสินค้าก่อน' }, 409)
    const [gone] = await db.delete(suppliers).where(eq(suppliers.code, code)).returning()
    if (gone) await audit(db, c.get('email'), 'suppliers', code, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .get('/api/products', async (c) => {
    const db = getDb(c.env.DB)
    return c.json({
      products: await db.select().from(products).orderBy(products.code),
      categories: await db.select().from(categories).orderBy(categories.code),
      suppliers: await db.select().from(suppliers).orderBy(suppliers.code),
      photos: await db.select({ id: images.id, productId: images.productId }).from(images).where(isNotNull(images.productId)).orderBy(images.id),
    })
  })
  .post('/api/products/:id/photos', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    if (!(await db.select({ id: products.id }).from(products).where(eq(products.id, Number(id)))).length) return c.json({ error: 'ไม่พบสินค้า' }, 404)
    const up = await storeUpload(c, db)
    if ('error' in up) return c.json({ error: up.error }, up.status)
    const [img] = await db.insert(images).values({ source: 'product_upload', storagePath: up.storagePath, sha256: up.sha, bytes: up.size, receivedAt: Date.now(), uploadedBy: c.get('email'), productId: Number(id) }).returning({ id: images.id })
    await audit(db, c.get('email'), 'images', img!.id, 'insert', null, { productId: Number(id) })
    return c.json({ id: img!.id })
  })
  .delete('/api/images/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [img] = await db.select().from(images).where(eq(images.id, Number(id)))
    if (!img) return c.json({ ok: true })
    // Sales and bill photos are evidence for the figures; only product photos can be removed here
    if (img.source !== 'product_upload') return c.json({ error: 'ลบได้เฉพาะรูปสินค้า' }, 409)
    await db.delete(images).where(eq(images.id, img.id))
    await c.env.IMAGES.delete(img.storagePath)
    await audit(db, c.get('email'), 'images', img.id, 'delete', { productId: img.productId, storagePath: img.storagePath }, null)
    return c.json({ ok: true })
  })
  .post('/api/products', async (c) => {
    const { category, name, nameEn, price = null, unitCost = null, supplier = null, note } = await body(c)
    const db = getDb(c.env.DB)
    if (typeof category !== 'string' || !(await categoryExists(db, category)) || typeof name !== 'string' || !name.trim() || !isMoney(price) || !isMoney(unitCost) || (supplier !== null && typeof supplier !== 'string'))
      return c.json({ error: 'ต้องมีหมวดและชื่อ ราคา/ทุนเป็นจำนวนเต็มบาท' }, 400)
    const codes = await usedCodes(db)
    const facts = { price: price as number | null, unitCost: unitCost as number | null, supplier: (supplier as string | null) || null }
    const values = {
      code: nextCode(category, codes), category, name: name.trim(), nameEn: typeof nameEn === 'string' && nameEn.trim() ? nameEn.trim() : null,
      ...facts, costStatus: facts.unitCost === null ? ('unknown' as const) : ('confirmed' as const), completeness: completenessOf(facts),
      note: typeof note === 'string' && note.trim() ? note.trim() : null,
    }
    try {
      const [row] = await db.insert(products).values(values).returning()
      await audit(db, c.get('email'), 'products', row!.id, 'insert', null, values)
      return c.json(row)
    } catch {
      return c.json({ error: 'ไม่พบแหล่งซื้อนี้' }, 400)
    }
  })
  .patch('/api/products/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(products).where(eq(products.id, Number(id)))
    if (!old) return c.json({ error: 'ไม่พบสินค้า' }, 404)
    const b = await body(c)
    const text = (v: unknown, keep: string | null) => (v === undefined ? keep : typeof v === 'string' && v.trim() ? v.trim() : null)
    const name = b.name === undefined ? old.name : typeof b.name === 'string' ? b.name.trim() : ''
    const price = b.price === undefined ? old.price : b.price
    const unitCost = b.unitCost === undefined ? old.unitCost : b.unitCost
    const aliases = b.aliases === undefined ? old.aliases : b.aliases
    // A code typed by hand wins over the category picker: its prefix is the category
    const typed = typeof b.code === 'string' ? b.code.trim().toUpperCase() : old.code
    const retyped = typed !== old.code
    if (retyped && !CODE_RE.test(typed)) return c.json({ error: 'รหัสต้องเป็นแบบ AB-001' }, 400)
    if (retyped && (await usedCodes(db, old.id)).includes(typed)) return c.json({ error: `รหัส ${typed} มีสินค้าอื่นใช้อยู่ หรือเคยใช้แล้ว` }, 409)
    const category = retyped ? typed.slice(0, 2) : b.category === undefined ? old.category : b.category
    if (!name || !isMoney(price) || !isMoney(unitCost) || !Array.isArray(aliases) || !aliases.every((a) => typeof a === 'string') || (b.active !== undefined && typeof b.active !== 'boolean') || typeof category !== 'string' || !(await categoryExists(db, category)))
      return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
    const facts = { price: price as number | null, unitCost: unitCost as number | null, supplier: text(b.supplier, old.supplier) }
    const cleanAliases = (aliases as string[]).map((a) => a.trim()).filter(Boolean)
    // Moving category gives the next code there; the old code stays as a nickname so old paper still matches and it is never reused
    const code = retyped ? typed : category !== old.category ? nextCode(category, await usedCodes(db)) : old.code
    const kept = cleanAliases.filter((a) => a !== code)
    const values = {
      name, nameEn: text(b.nameEn, old.nameEn), ...facts, category, code,
      aliases: code !== old.code && !kept.includes(old.code) ? [...kept, old.code] : kept,
      costStatus: facts.unitCost === null ? ('unknown' as const) : old.unitCost === facts.unitCost ? old.costStatus : ('confirmed' as const),
      completeness: completenessOf(facts), note: text(b.note, old.note), active: (b.active as boolean | undefined) ?? old.active,
    }
    try {
      const [row] = await db.update(products).set(values).where(eq(products.id, old.id)).returning()
      await audit(db, c.get('email'), 'products', old.id, 'update', old, row)
      return c.json(row)
    } catch {
      return c.json({ error: 'ไม่พบแหล่งซื้อนี้' }, 400)
    }
  })
  .delete('/api/products/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const pid = Number(id)
    const [old] = await db.select().from(products).where(eq(products.id, pid))
    if (!old) return c.json({ error: 'ไม่พบสินค้า' }, 404)
    // Sales, bills and stock history must keep pointing at their product, so only never-used products can go
    const used = await Promise.all([
      db.$count(saleLines, eq(saleLines.product, pid)), db.$count(billLines, eq(billLines.product, pid)), db.$count(purchaseLines, eq(purchaseLines.product, pid)),
      db.$count(stockCounts, eq(stockCounts.product, pid)), db.$count(stockMovements, eq(stockMovements.product, pid)), db.$count(selfMadeCosts, eq(selfMadeCosts.product, pid)),
    ])
    if (used.some(Boolean)) return c.json({ error: `${old.code} มีในยอดขาย บิล หรือการนับสต็อกแล้ว ลบไม่ได้ ให้เอาติ๊ก "ยังขายอยู่" ออกแทน` }, 409)
    const photos = await db.select().from(images).where(and(eq(images.productId, pid), eq(images.source, 'product_upload')))
    if (photos.length) await db.delete(images).where(and(eq(images.productId, pid), eq(images.source, 'product_upload')))
    await db.update(images).set({ productId: null }).where(eq(images.productId, pid))
    await db.delete(products).where(eq(products.id, pid))
    await Promise.all(photos.map((p) => c.env.IMAGES.delete(p.storagePath)))
    await audit(db, c.get('email'), 'products', pid, 'delete', old, null)
    return c.json({ ok: true })
  })
  .get('/api/rates', async (c) => c.json(await getDb(c.env.DB).select().from(rateSettings).orderBy(rateSettings.kind, rateSettings.effectiveFromMonth)))
  .post('/api/rates', async (c) => {
    const { kind, amount, effectiveFromMonth, months = null } = await body(c)
    const monthsOk = months === null || (Array.isArray(months) && months.length > 0 && months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12))
    if (!RATE_KINDS.includes(kind as RateKind) || !isBaht(amount) || (kind === 'card_fee_pct' && (amount as number) > 100) || typeof effectiveFromMonth !== 'string' || !MONTH_RE.test(effectiveFromMonth) || !monthsOk)
      return c.json({ error: 'ข้อมูลอัตราไม่ถูกต้อง' }, 400)
    const db = getDb(c.env.DB)
    const next = { kind: kind as RateKind, amount: amount as number, effectiveFromMonth, months: months === null ? null : [...new Set(months as number[])].sort((a, b) => a - b) }
    const existing = await db.select().from(rateSettings)
    if (clashes(next, existing)) return c.json({ error: 'มีอัตราที่เริ่มเดือนเดียวกันและครอบคลุมเดือนเดียวกันอยู่แล้ว ให้ลบอันเดิมก่อน' }, 409)
    const [row] = await db.insert(rateSettings).values(next).returning()
    await audit(db, c.get('email'), 'rate_settings', row!.id, 'insert', null, next)
    return c.json(row)
  })
  .patch('/api/rates/:id', async (c) => {
    const id = c.req.param('id')
    const { amount, effectiveFromMonth } = await body(c)
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const all = await db.select().from(rateSettings)
    const old = all.find((r) => r.id === Number(id))
    if (!old) return c.json({ error: 'ไม่พบอัตรา' }, 404)
    const next = { kind: old.kind, months: old.months, amount: amount ?? old.amount, effectiveFromMonth: effectiveFromMonth ?? old.effectiveFromMonth }
    if (!isBaht(next.amount) || (old.kind === 'card_fee_pct' && next.amount > 100) || typeof next.effectiveFromMonth !== 'string' || !MONTH_RE.test(next.effectiveFromMonth))
      return c.json({ error: 'ข้อมูลอัตราไม่ถูกต้อง' }, 400)
    const checked = next as typeof old
    if (clashes(checked, all.filter((r) => r.id !== old.id))) return c.json({ error: 'มีอัตราที่เริ่มเดือนเดียวกันและครอบคลุมเดือนเดียวกันอยู่แล้ว' }, 409)
    const [row] = await db.update(rateSettings).set({ amount: checked.amount, effectiveFromMonth: checked.effectiveFromMonth }).where(eq(rateSettings.id, old.id)).returning()
    await audit(db, c.get('email'), 'rate_settings', id, 'update', old, row)
    return c.json(row)
  })
  .delete('/api/rates/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [gone] = await db.delete(rateSettings).where(eq(rateSettings.id, Number(id))).returning()
    if (gone) await audit(db, c.get('email'), 'rate_settings', id, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .get('/api/stock', async (c) => {
    const db = getDb(c.env.DB)
    const all = await db.select({ id: products.id, code: products.code, name: products.name, active: products.active }).from(products).orderBy(products.code)
    const ins = await db.select({ product: billLines.product, date: purchaseBills.billDate, qty: billLines.qty }).from(billLines)
      .innerJoin(purchaseBills, eq(purchaseBills.id, billLines.bill)).where(and(eq(purchaseBills.status, 'confirmed'), isNotNull(billLines.product)))
    const outs = await db.select({ product: saleLines.product, date: dailyReports.businessDate, qty: saleLines.qty }).from(saleLines)
      .innerJoin(dailyReports, eq(dailyReports.id, saleLines.report)).where(and(eq(dailyReports.status, 'confirmed'), isNotNull(saleLines.product)))
    const counts = (await db.select().from(stockCounts)).map((x) => ({ product: x.product, date: thaiDate(x.countedAt), qty: x.qty }))
    const today = thaiDate(Date.now())
    const rows = stockOf(all.map((p) => p.id), ins as Move[], outs as Move[], counts, today)
    return c.json({ today, rows: rows.map((r, i) => ({ ...r, code: all[i]!.code, name: all[i]!.name, active: all[i]!.active })) })
  })
  .post('/api/stock/counts', async (c) => {
    const { date, counts } = await body(c)
    const ok = (x: unknown) => { const v = x as { product: number; qty: number }; return !!v && Number.isInteger(v.product) && Number.isInteger(v.qty) && v.qty >= 0 }
    if (!isDate(date) || !Array.isArray(counts) || !counts.length || !counts.every(ok)) return c.json({ error: 'ต้องมีวันที่ และจำนวนที่นับเป็นจำนวนเต็ม 0 ขึ้นไป' }, 400)
    const db = getDb(c.env.DB)
    const list = counts as { product: number; qty: number }[]
    const ids = [...new Set(list.map((x) => x.product))]
    if ((await db.select({ id: products.id }).from(products).where(inArray(products.id, ids))).length !== ids.length) return c.json({ error: 'มีรหัสสินค้าที่ไม่มีในระบบ' }, 400)
    const counted = await db.select({ product: stockCounts.product }).from(stockCounts).where(inArray(stockCounts.product, ids))
    // Noon Thai time on the count date, so thaiDate() gives the same date back
    const countedAt = Date.parse(`${date}T12:00:00+07:00`)
    for (const x of list) await db.insert(stockCounts).values({ product: x.product, qty: x.qty, countedAt, isInitial: !counted.some((k) => k.product === x.product) })
    await audit(db, c.get('email'), 'stock_counts', date as string, 'insert', null, { counts: list })
    return c.json({ ok: true })
  })
  .get('/api/stock/counts', async (c) => {
    const rows = await getDb(c.env.DB).select({ id: stockCounts.id, product: stockCounts.product, code: products.code, name: products.name, qty: stockCounts.qty, countedAt: stockCounts.countedAt })
      .from(stockCounts).innerJoin(products, eq(products.id, stockCounts.product)).orderBy(desc(stockCounts.countedAt), products.code).limit(200)
    return c.json(rows.map(({ countedAt, ...r }) => ({ ...r, date: thaiDate(countedAt) })))
  })
  .patch('/api/stock/counts/:id', async (c) => {
    const id = c.req.param('id')
    const { date, qty } = await body(c)
    if (!isId(id) || !isDate(date) || !Number.isInteger(qty) || (qty as number) < 0) return c.json({ error: 'ต้องมีวันที่ และจำนวนที่นับเป็นจำนวนเต็ม 0 ขึ้นไป' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(stockCounts).where(eq(stockCounts.id, Number(id)))
    if (!old) return c.json({ error: 'ไม่พบการนับนี้' }, 404)
    const [row] = await db.update(stockCounts).set({ qty: qty as number, countedAt: Date.parse(`${date}T12:00:00+07:00`) }).where(eq(stockCounts.id, old.id)).returning()
    await audit(db, c.get('email'), 'stock_counts', id, 'update', old, row)
    return c.json({ ok: true })
  })
  .delete('/api/stock/counts/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [gone] = await db.delete(stockCounts).where(eq(stockCounts.id, Number(id))).returning()
    if (gone) await audit(db, c.get('email'), 'stock_counts', id, 'delete', gone, null)
    return c.json({ ok: true })
  })
  .route('/', review)
  .get('/api/audit', async (c) => c.json(await getDb(c.env.DB).select().from(auditLog).orderBy(desc(auditLog.id)).limit(100)))

/** Checks an uploaded photo (raw body) and stores it in R2. Same photo twice is refused by its sha256. */
async function storeUpload(c: Context<AppEnv>, db: ReturnType<typeof getDb>) {
  const contentType = c.req.header('content-type') ?? ''
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) return { error: 'ต้องเป็นรูป JPEG, PNG หรือ WebP', status: 400 as const }
  const bytes = await c.req.arrayBuffer()
  if (bytes.byteLength === 0 || bytes.byteLength > 10_000_000) return { error: 'รูปต้องไม่เกิน 10 MB', status: 400 as const }
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if ((await db.select({ id: images.id }).from(images).where(eq(images.sha256, sha))).length) return { error: 'รูปนี้อัปโหลดไปแล้ว', status: 409 as const }
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  const storagePath = `images/${today.slice(0, 4)}/${today.slice(5, 7)}/${sha}.${contentType.split('/')[1]}`
  await c.env.IMAGES.put(storagePath, bytes, { httpMetadata: { contentType } })
  return { storagePath, sha, size: bytes.byteLength, today }
}

export type AppType = typeof app
export default {
  fetch: app.fetch,
  // Cron times are UTC (Thai time = UTC+7)
  async scheduled(event: ScheduledController, env: Env) {
    const db = getDb(env.DB)
    if (event.cron === CRON_MORNING_NOTICE) {
      if (env.LINE_CHANNEL_TOKEN) await notifyOwner(db, lineApi(env.LINE_CHANNEL_TOKEN))
    } else if (event.cron === CRON_WEEKLY_BACKUP) {
      await backup(env.DB, env.BACKUPS, new Date(event.scheduledTime))
    } else {
      // Every 5 minutes: read waiting days with Gemini, only when its key is set
      const reader = readerFor(env)
      if (reader) await retryReads({ db, images: env.IMAGES, reader })
    }
  },
} satisfies ExportedHandler<Env>
