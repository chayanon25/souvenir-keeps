import { Hono } from 'hono'
import { asc, eq, inArray, sql } from 'drizzle-orm'
import { canConfirmDay, totalsDifference } from '../domain/review'
import { readerFor, readReport } from './ai'
import { getDb } from './db/client'
import { dailyReports, images, products, reportMessages, saleLines, staff } from './db/schema'
import { audit, body, CLOSED_ERROR, isBaht, isId, monthClosed, type AppEnv } from './http'

const WAITING = ['received', 'parsed', 'parse_failed', 'pending_review'] as const
const PAYMENTS = ['cash', 'transfer', 'card'] as const

const reviewLines = (lines: (typeof saleLines.$inferSelect)[]) =>
  lines.map((l) => ({ productId: l.product === null ? null : String(l.product), qty: l.qty, unitPrice: l.unitPrice, confidence: l.confidence / 100, candidateCount: l.candidates.length }))

/** Days the AI has read (or failed to read) that wait for the owner, and the actions on them. */
export const review = new Hono<AppEnv>()
  .get('/api/review', async (c) => {
    const db = getDb(c.env.DB)
    const rows = await db
      .select({
        id: dailyReports.id, date: dailyReports.businessDate, status: dailyReports.status, writtenTotal: dailyReports.writtenTotal,
        lines: sql<number>`(select count(*) from sale_lines s where s.report = daily_reports.id)`,
        needsReview: sql<number>`(select count(*) from sale_lines s where s.report = daily_reports.id and s.needs_review = 1)`,
        photos: sql<number>`(select count(*) from report_messages m where m.report = daily_reports.id and m.type = 'image')`,
      })
      .from(dailyReports)
      .where(inArray(dailyReports.status, [...WAITING]))
      .orderBy(asc(dailyReports.businessDate))
    return c.json(rows)
  })
  .get('/api/review/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, Number(id)))
    if (!report) return c.json({ error: 'ไม่พบรายงาน' }, 404)
    const lines = await db.select().from(saleLines).where(eq(saleLines.report, report.id)).orderBy(saleLines.id)
    const messages = await db
      .select({ id: reportMessages.id, type: reportMessages.type, text: reportMessages.text, imageId: reportMessages.imageId, receivedAt: reportMessages.receivedAt, senderId: reportMessages.sender, sender: staff.name, approved: staff.active })
      .from(reportMessages)
      .leftJoin(staff, eq(staff.lineUserId, reportMessages.sender))
      .where(eq(reportMessages.report, report.id))
      .orderBy(reportMessages.receivedAt)
    return c.json({ report, lines, messages, difference: totalsDifference(reviewLines(lines), report.writtenTotal), canConfirm: canConfirmDay(reviewLines(lines), report.writtenTotal) })
  })
  .get('/api/images/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const [img] = await getDb(c.env.DB).select().from(images).where(eq(images.id, Number(id)))
    const obj = img && (await c.env.IMAGES.get(img.storagePath))
    if (!obj) return c.json({ error: 'ไม่พบรูป' }, 404)
    return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg', 'cache-control': 'private, max-age=86400' } })
  })
  .patch('/api/sale-lines/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [line] = await db.select().from(saleLines).where(eq(saleLines.id, Number(id)))
    if (!line) return c.json({ error: 'ไม่พบรายการ' }, 404)
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, line.report))
    if (report!.status === 'confirmed' || report!.status === 'closed') return c.json({ error: 'วันนี้ยืนยันแล้ว แก้ไม่ได้' }, 409)
    const b = await body(c)
    const qty = b.qty ?? line.qty
    const unitPrice = b.unitPrice ?? line.unitPrice
    const paymentMethod = b.paymentMethod ?? line.paymentMethod
    if (!Number.isInteger(qty) || (qty as number) < 1 || !isBaht(unitPrice) || !(PAYMENTS as readonly unknown[]).includes(paymentMethod)) return c.json({ error: 'จำนวน ราคา หรือช่องทางไม่ถูกต้อง' }, 400)
    let product = line.product
    if (b.product !== undefined) {
      if (b.product !== null && (!Number.isInteger(b.product) || !(await db.select({ id: products.id }).from(products).where(eq(products.id, b.product as number))).length))
        return c.json({ error: 'ไม่พบสินค้า' }, 400)
      product = b.product as number | null
    }
    const values = { product, qty: qty as number, unitPrice, lineTotal: (qty as number) * unitPrice, paymentMethod: paymentMethod as (typeof PAYMENTS)[number], resolvedBy: 'owner' as const, needsReview: product === null }
    const [row] = await db.update(saleLines).set(values).where(eq(saleLines.id, line.id)).returning()
    // The name staff wrote becomes a nickname of the product, so the AI matches it next time
    if (product !== null && product !== line.product) {
      const [p] = await db.select({ aliases: products.aliases }).from(products).where(eq(products.id, product))
      if (p && !p.aliases.includes(line.rawText)) await db.update(products).set({ aliases: [...p.aliases, line.rawText] }).where(eq(products.id, product))
    }
    await audit(db, c.get('email'), 'sale_lines', line.id, 'update', line, row)
    return c.json(row)
  })
  .post('/api/review/:id/lines', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, Number(id)))
    if (!report) return c.json({ error: 'ไม่พบรายงาน' }, 404)
    if (!(WAITING as readonly string[]).includes(report.status)) return c.json({ error: 'วันนี้ยืนยันแล้ว แก้ไม่ได้' }, 409)
    const b = await body(c)
    const paymentMethod = b.paymentMethod ?? 'cash'
    const product = b.product ?? null
    if (!Number.isInteger(b.qty) || (b.qty as number) < 1 || !isBaht(b.unitPrice) || !(PAYMENTS as readonly unknown[]).includes(paymentMethod)) return c.json({ error: 'จำนวน ราคา หรือช่องทางไม่ถูกต้อง' }, 400)
    if (product !== null && (!Number.isInteger(product) || !(await db.select({ id: products.id }).from(products).where(eq(products.id, product as number))).length)) return c.json({ error: 'ไม่พบสินค้า' }, 400)
    const qty = b.qty as number
    const values = {
      report: report.id, product: product as number | null, rawText: typeof b.rawText === 'string' && b.rawText.trim() ? b.rawText.trim() : 'เพิ่มโดยเจ้าของ',
      qty, unitPrice: b.unitPrice, lineTotal: qty * b.unitPrice, paymentMethod: paymentMethod as (typeof PAYMENTS)[number], confidence: 100, resolvedBy: 'owner' as const, needsReview: product === null,
    }
    const [row] = await db.insert(saleLines).values(values).returning()
    await audit(db, c.get('email'), 'sale_lines', row!.id, 'insert', null, row)
    return c.json(row)
  })
  .delete('/api/sale-lines/:id', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [line] = await db.select().from(saleLines).where(eq(saleLines.id, Number(id)))
    if (!line) return c.json({ ok: true })
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, line.report))
    if (report!.status === 'confirmed' || report!.status === 'closed') return c.json({ error: 'วันนี้ยืนยันแล้ว แก้ไม่ได้' }, 409)
    await db.delete(saleLines).where(eq(saleLines.id, line.id))
    await audit(db, c.get('email'), 'sale_lines', line.id, 'delete', line, null)
    return c.json({ ok: true })
  })
  .post('/api/review/:id/confirm', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, Number(id)))
    if (!report) return c.json({ error: 'ไม่พบรายงาน' }, 404)
    if (!(WAITING as readonly string[]).includes(report.status)) return c.json({ error: 'วันนี้ยืนยันหรือปิดไปแล้ว' }, 409)
    if (await monthClosed(db, report.businessDate.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    const lines = reviewLines(await db.select().from(saleLines).where(eq(saleLines.report, report.id)))
    if (!canConfirmDay(lines, report.writtenTotal)) return c.json({ error: 'ยังมีรายการที่ไม่มีรหัสสินค้า' }, 409)
    const difference = totalsDifference(lines, report.writtenTotal)
    if (difference && (await body(c)).acceptDifference !== true) return c.json({ error: 'ผลรวมไม่ตรงกับยอดที่เขียนในสมุด', difference }, 409)
    await db.update(dailyReports).set({ status: 'confirmed', confirmedAt: Date.now(), confirmedBy: c.get('email') }).where(eq(dailyReports.id, report.id))
    await db.update(saleLines).set({ needsReview: false }).where(eq(saleLines.report, report.id))
    await audit(db, c.get('email'), 'daily_reports', report.businessDate, 'confirm', { status: report.status }, { status: 'confirmed', difference })
    return c.json({ ok: true })
  })
  .post('/api/review/:id/closed', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const db = getDb(c.env.DB)
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, Number(id)))
    if (!report || !(WAITING as readonly string[]).includes(report.status)) return c.json({ error: 'ไม่พบรายงานที่รอตรวจ' }, 404)
    if (await monthClosed(db, report.businessDate.slice(0, 7))) return c.json({ error: CLOSED_ERROR }, 409)
    await db.update(dailyReports).set({ status: 'closed', closedFlag: true, confirmedAt: Date.now(), confirmedBy: c.get('email') }).where(eq(dailyReports.id, report.id))
    await audit(db, c.get('email'), 'daily_reports', report.businessDate, 'update', { status: report.status }, { status: 'closed' })
    return c.json({ ok: true })
  })
  .post('/api/review/:id/reread', async (c) => {
    const id = c.req.param('id')
    if (!isId(id)) return c.json({ error: 'bad id' }, 400)
    const reader = readerFor(c.env)
    if (!reader) {
      // No AI key: send the day back to wait for Claude on the owner's Mac (reads received days each night)
      const db = getDb(c.env.DB)
      const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, Number(id)))
      if (!report) return c.json({ error: 'ไม่พบวันนี้' }, 404)
      if (report.status === 'confirmed' || report.status === 'closed') return c.json({ error: 'วันนี้ยืนยันแล้ว แก้ไม่ได้' }, 409)
      await db.update(dailyReports).set({ status: 'received' }).where(eq(dailyReports.id, report.id))
      return c.json({ status: 'received' })
    }
    const status = await readReport({ db: getDb(c.env.DB), images: c.env.IMAGES, reader }, Number(id))
    return c.json({ status })
  })
  .get('/api/staff', async (c) => c.json(await getDb(c.env.DB).select().from(staff).orderBy(staff.createdAt)))
  // Approve a LINE sender as staff, or take access away; the review page and settings both use it
  .get('/api/reader', (c) => c.json({ reader: readerFor(c.env) ? 'gemini' : 'mac' }))
  // Approve a LINE sender as staff, take access away, or mark who is owner (owners get the morning notice)
  .patch('/api/staff/:lineUserId', async (c) => {
    const { active, role, name } = await body(c)
    if ((active !== undefined && typeof active !== 'boolean') || (role !== undefined && role !== 'staff' && role !== 'owner') || (name !== undefined && (typeof name !== 'string' || !name.trim())) || (active === undefined && role === undefined && name === undefined))
      return c.json({ error: 'ต้องมี active (true/false) role (staff/owner) หรือชื่อ' }, 400)
    const db = getDb(c.env.DB)
    const [old] = await db.select().from(staff).where(eq(staff.lineUserId, c.req.param('lineUserId')))
    if (!old) return c.json({ error: 'ไม่พบคนนี้' }, 404)
    const set = { ...(active !== undefined && { active: active as boolean }), ...(role !== undefined && { role: role as 'staff' | 'owner' }), ...(typeof name === 'string' && { name: name.trim() }) }
    const [s] = await db.update(staff).set(set).where(eq(staff.id, old.id)).returning()
    await audit(db, c.get('email'), 'staff', old.id, 'update', { active: old.active, role: old.role, name: old.name }, set)
    return c.json(s)
  })
