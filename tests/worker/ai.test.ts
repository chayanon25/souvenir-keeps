import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { dailyReports, products, reportMessages, saleLines, staff } from '@/worker/db/schema'
import { readReport, retryReads, type SalesReader } from '@/worker/ai'

const reader = (reply: unknown): SalesReader & { calls: number } => {
  const r = { name: 'fake', calls: 0, read: async () => { r.calls++; if (reply instanceof Error) throw reply; return reply } }
  return r
}

async function dayWithMessage(date: string, active = true) {
  const db = getDb(env.DB)
  await seedBase(db)
  const user = `U-${date}-${active}`
  await db.insert(staff).values({ lineUserId: user, name: 's', active })
  const [r] = await db.insert(dailyReports).values({ businessDate: date }).returning()
  await db.insert(reportMessages).values({ report: r!.id, lineMessageId: `m-${date}-${active}`, sender: user, type: 'text', text: 'กำไล 2 200', receivedAt: 1 })
  await db.insert(products).values({ code: `BR-${date.slice(8)}1`, category: 'BR', name: 'กำไล', price: 100 }).onConflictDoNothing()
  return { db, id: r!.id, code: `BR-${date.slice(8)}1` }
}

describe('readReport', () => {
  it('puts what the AI read into pending review, and replaces it on a second read', async () => {
    const { db, id, code } = await dayWithMessage('2026-12-20')
    const reply = { written_total: 200, lines: [{ raw_text: 'กำไล', raw_text_th: 'กำไลข้อมือ', qty: 2, unit_price: 100, payment_method: 'cash', product_code: code, confidence: 0.9 }] }
    expect(await readReport({ db, images: env.IMAGES, reader: reader(reply) }, id)).toBe('pending_review')
    expect(await readReport({ db, images: env.IMAGES, reader: reader(reply) }, id)).toBe('pending_review')
    const lines = await db.select().from(saleLines).where(eq(saleLines.report, id))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ rawTextTh: 'กำไลข้อมือ', lineTotal: 200, resolvedBy: 'ai', needsReview: false })
    const [r] = await db.select().from(dailyReports).where(eq(dailyReports.id, id))
    expect(r).toMatchObject({ status: 'pending_review', writtenTotal: 200, parseAttempts: 2 })
  })

  it('saves a full notebook page (more lines than D1 allows values in one statement)', async () => {
    const { db, id, code } = await dayWithMessage('2026-12-25')
    const lines = Array.from({ length: 15 }, (_, i) => ({ raw_text: `item ${i}`, qty: 1, unit_price: 100, payment_method: 'cash', product_code: code, confidence: 0.9 }))
    expect(await readReport({ db, images: env.IMAGES, reader: reader({ written_total: 1500, lines }) }, id)).toBe('pending_review')
    expect(await db.select().from(saleLines).where(eq(saleLines.report, id))).toHaveLength(15)
  })

  it('marks the day read-failed when the AI errors or answers nonsense, keeping nothing half-filled', async () => {
    const { db, id } = await dayWithMessage('2026-12-21')
    expect(await readReport({ db, images: env.IMAGES, reader: reader(new Error('down')) }, id)).toBe('parse_failed')
    expect(await readReport({ db, images: env.IMAGES, reader: reader({ lines: [{ raw_text: '', qty: 0 }] }) }, id)).toBe('parse_failed')
    expect(await db.select().from(saleLines).where(eq(saleLines.report, id))).toHaveLength(0)
  })

  it('does not read messages from people not yet approved', async () => {
    const { db, id } = await dayWithMessage('2026-12-22', false)
    const fake = reader({ lines: [] })
    expect(await readReport({ db, images: env.IMAGES, reader: fake }, id)).toBe('skipped')
    expect(fake.calls).toBe(0)
  })

  it('a total typed on the web replaces AI lines, so the day is not counted twice', async () => {
    const { db, id, code } = await dayWithMessage('2026-12-23')
    await readReport({ db, images: env.IMAGES, reader: reader({ lines: [{ raw_text: 'กำไล', qty: 2, unit_price: 100, product_code: code, confidence: 0.9 }] }) }, id)
    await SELF.fetch('https://x/api/days/2026-12-23', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sales: 500 }) })
    const m = await (await SELF.fetch('https://x/api/months/2026-12')).json<{ daily: { rows: { date: string; sales: number }[] } }>()
    expect(m.daily.rows.find((r) => r.date === '2026-12-23')?.sales).toBe(500)
  })
})

describe('retryReads', () => {
  it('re-reads failed days but gives up after 3 attempts', async () => {
    const { db, id } = await dayWithMessage('2026-12-24')
    await db.update(dailyReports).set({ status: 'parse_failed', parseAttempts: 1 }).where(eq(dailyReports.id, id))
    const ok = { written_total: null, lines: [] }
    expect(await retryReads({ db, images: env.IMAGES, reader: reader(ok) })).toBeGreaterThanOrEqual(1)
    const [r] = await db.select().from(dailyReports).where(eq(dailyReports.id, id))
    expect(r!.status).toBe('pending_review')

    await db.update(dailyReports).set({ status: 'parse_failed', parseAttempts: 3 }).where(eq(dailyReports.id, id))
    const spy = reader(ok)
    await retryReads({ db, images: env.IMAGES, reader: spy })
    const [r2] = await db.select().from(dailyReports).where(eq(dailyReports.id, id))
    expect(r2!.status).toBe('parse_failed')
  })
})
