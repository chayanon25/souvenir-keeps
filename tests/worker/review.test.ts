import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { dailyReports, images, products, reportMessages, saleLines } from '@/worker/db/schema'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function pendingDay(date: string, writtenTotal: number | null) {
  const db = getDb(env.DB)
  await seedBase(db)
  const [p] = await db.insert(products).values({ code: `NE-${date.slice(8)}1`, category: 'NE', name: 'สร้อย', price: 120 }).returning()
  const [r] = await db.insert(dailyReports).values({ businessDate: date, status: 'pending_review', writtenTotal }).returning()
  await env.IMAGES.put(`images/t/${date}.jpg`, 'jpeg-bytes', { httpMetadata: { contentType: 'image/jpeg' } })
  const [img] = await db.insert(images).values({ source: 'line', storagePath: `images/t/${date}.jpg`, sha256: `sha-${date}`, receivedAt: 1, reportId: r!.id }).returning()
  await db.insert(reportMessages).values({ report: r!.id, lineMessageId: `rv-${date}`, type: 'image', imageId: img!.id, receivedAt: 1 })
  const [sure] = await db.insert(saleLines).values({ report: r!.id, product: p!.id, rawText: 'สร้อย', qty: 1, unitPrice: 120, lineTotal: 120, confidence: 90, resolvedBy: 'ai', needsReview: false }).returning()
  const [unsure] = await db.insert(saleLines).values({ report: r!.id, rawText: 'สร้อยเปลือกหอย', qty: 2, unitPrice: 100, lineTotal: 200, confidence: 40, candidates: [{ productId: p!.id, confidence: 40 }], needsReview: true }).returning()
  return { db, reportId: r!.id, productId: p!.id, sure: sure!.id, unsure: unsure!.id, imageId: img!.id }
}

describe('review', () => {
  it('lists days waiting and shows one day with its photos and lines', async () => {
    const { reportId, imageId } = await pendingDay('2026-12-24', 320)
    const list = await (await SELF.fetch('https://x/api/review')).json<{ id: number; date: string; needsReview: number }[]>()
    expect(list.find((d) => d.id === reportId)).toMatchObject({ date: '2026-12-24', needsReview: 1 })
    const day = await (await SELF.fetch(`https://x/api/review/${reportId}`)).json<{ lines: unknown[]; messages: { imageId: number | null }[]; difference: number | null }>()
    expect(day.lines).toHaveLength(2)
    expect(day.messages[0]!.imageId).toBe(imageId)
    expect(day.difference).toBe(0)
    const img = await SELF.fetch(`https://x/api/images/${imageId}`)
    expect(img.headers.get('content-type')).toBe('image/jpeg')
    expect(await img.text()).toBe('jpeg-bytes')
  })

  it('refuses to confirm until every line has a product, then counts the day', async () => {
    const { db, reportId, productId, unsure } = await pendingDay('2026-12-25', 320)
    expect((await send('POST', `/api/review/${reportId}/confirm`)).status).toBe(409)
    const res = await send('PATCH', `/api/sale-lines/${unsure}`, { product: productId })
    expect(res.status).toBe(200)
    const [line] = await db.select().from(saleLines).where(eq(saleLines.id, unsure))
    expect(line).toMatchObject({ product: productId, resolvedBy: 'owner', needsReview: false })
    const [p] = await db.select().from(products).where(eq(products.id, productId))
    expect(p!.aliases).toContain('สร้อยเปลือกหอย')
    expect((await send('POST', `/api/review/${reportId}/confirm`)).status).toBe(200)
    const m = await (await SELF.fetch('https://x/api/months/2026-12')).json<{ daily: { rows: { date: string; sales: number }[] } }>()
    expect(m.daily.rows.find((r) => r.date === '2026-12-25')?.sales).toBe(320)
  })

  it('warns when the lines do not add up to the written total and needs an explicit ok', async () => {
    const { reportId, productId, unsure } = await pendingDay('2026-12-26', 999)
    await send('PATCH', `/api/sale-lines/${unsure}`, { product: productId, qty: 2, unitPrice: 100 })
    const r = await send('POST', `/api/review/${reportId}/confirm`)
    expect(r.status).toBe(409)
    expect(((await r.json()) as { difference: number }).difference).toBe(320 - 999)
    expect((await send('POST', `/api/review/${reportId}/confirm`, { acceptDifference: true })).status).toBe(200)
  })

  it('marks a day as shop closed so no wage is counted', async () => {
    const { reportId } = await pendingDay('2026-12-27', null)
    expect((await send('POST', `/api/review/${reportId}/closed`)).status).toBe(200)
    const m = await (await SELF.fetch('https://x/api/months/2026-12')).json<{ daily: { rows: { date: string }[] } }>()
    expect(m.daily.rows.find((r) => r.date === '2026-12-27')).toBeUndefined()
  })

  it('rejects edits with bad values and edits to confirmed days', async () => {
    const { reportId, productId, sure, unsure } = await pendingDay('2026-12-28', null)
    expect((await send('PATCH', `/api/sale-lines/${unsure}`, { qty: 0 })).status).toBe(400)
    expect((await send('PATCH', `/api/sale-lines/${unsure}`, { product: 999999 })).status).toBe(400)
    await send('PATCH', `/api/sale-lines/${unsure}`, { product: productId })
    await send('POST', `/api/review/${reportId}/confirm`)
    expect((await send('PATCH', `/api/sale-lines/${sure}`, { qty: 5 })).status).toBe(409)
  })
})
