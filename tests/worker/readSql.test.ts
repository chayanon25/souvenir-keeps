import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { getDb } from '@/worker/db/client'
import { dailyReports, saleLines } from '@/worker/db/schema'
import { readToSql, WEB_NOTE } from '@/worker/import/toSql'

const run = (sql: string) => env.DB.batch(sql.split(';\n').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)))
const line = { rawText: "ပု 'x'", rawTextTh: 'สร้อย', qty: 2, unitPrice: 100, lineTotal: 200, paymentMethod: 'cash', product: null, confidence: 60, candidates: [{ productId: 1, confidence: 0 }], resolvedBy: null, needsReview: true }

describe('readToSql', () => {
  it('replaces read lines, keeps a web total, and sends the day to review', async () => {
    const db = getDb(env.DB)
    const [r] = await db.insert(dailyReports).values({ businessDate: '2026-12-26' }).returning()
    await db.insert(saleLines).values([{ report: r!.id, rawText: 'old read', qty: 1, unitPrice: 5, lineTotal: 5 }, { report: r!.id, rawText: WEB_NOTE, qty: 1, unitPrice: 9, lineTotal: 9 }])
    await run(readToSql(r!.id, { writtenTotal: 200, writtenWage: 400, writtenNet: -200 }, [line]))
    const lines = await db.select().from(saleLines).where(eq(saleLines.report, r!.id))
    expect(lines.map((l) => l.rawText).sort()).toEqual([WEB_NOTE, "ပု 'x'"].sort())
    expect(lines.find((l) => l.rawTextTh)).toMatchObject({ candidates: [{ productId: 1, confidence: 0 }], needsReview: true })
    const [d] = await db.select().from(dailyReports).where(eq(dailyReports.id, r!.id))
    expect(d).toMatchObject({ status: 'pending_review', writtenTotal: 200, writtenNet: -200 })
  })

  it('leaves a confirmed day untouched', async () => {
    const db = getDb(env.DB)
    const [r] = await db.insert(dailyReports).values({ businessDate: '2026-12-27', status: 'confirmed' }).returning()
    await run(readToSql(r!.id, { writtenTotal: 1, writtenWage: null, writtenNet: null }, [line]))
    expect(await db.select().from(saleLines).where(eq(saleLines.report, r!.id))).toHaveLength(0)
    const [d] = await db.select().from(dailyReports).where(eq(dailyReports.id, r!.id))
    expect(d).toMatchObject({ status: 'confirmed', writtenTotal: null })
  })
})
