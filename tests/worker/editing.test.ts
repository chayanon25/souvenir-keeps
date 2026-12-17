import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { dailyReports, products, saleLines } from '@/worker/db/schema'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

describe('owner edits', () => {
  it('adds, edits and deletes a supplier, refusing delete while a product uses it', async () => {
    await seedBase(getDb(env.DB))
    const s = await (await send('POST', '/api/suppliers', { name: 'ร้านส่ง ข', type: 'wholesale' })).json<{ code: string; hasBill: boolean }>()
    expect(s.hasBill).toBe(true)
    expect((await send('POST', '/api/suppliers', { name: '', type: 'wholesale' })).status).toBe(400)
    expect(await (await send('PATCH', `/api/suppliers/${s.code}`, { name: 'เฟิร์น', type: 'self_made', hasBill: false })).json()).toMatchObject({ name: 'เฟิร์น', type: 'self_made', hasBill: false })
    const p = await (await send('POST', '/api/products', { category: 'NE', name: 'สร้อย', supplier: s.code })).json<{ id: number }>()
    expect((await send('DELETE', `/api/suppliers/${s.code}`)).status).toBe(409)
    await send('DELETE', `/api/products/${p.id}`)
    expect((await send('DELETE', `/api/suppliers/${s.code}`)).status).toBe(200)
  })

  it('edits and deletes a stock count', async () => {
    await seedBase(getDb(env.DB))
    const p = await (await send('POST', '/api/products', { category: 'NE', name: 'นับ' })).json<{ id: number }>()
    await send('POST', '/api/stock/counts', { date: '2026-12-10', counts: [{ product: p.id, qty: 5 }] })
    const [c] = (await (await SELF.fetch('https://x/api/stock/counts')).json<{ id: number; product: number; qty: number; date: string }[]>()).filter((x) => x.product === p.id)
    expect(c).toMatchObject({ qty: 5, date: '2026-12-10' })
    expect((await send('PATCH', `/api/stock/counts/${c!.id}`, { date: '2026-12-11', qty: -1 })).status).toBe(400)
    await send('PATCH', `/api/stock/counts/${c!.id}`, { date: '2026-12-11', qty: 7 })
    const after = (await (await SELF.fetch('https://x/api/stock/counts')).json<{ id: number; qty: number; date: string }[]>()).find((x) => x.id === c!.id)
    expect(after).toMatchObject({ qty: 7, date: '2026-12-11' })
    await send('DELETE', `/api/stock/counts/${c!.id}`)
    expect((await (await SELF.fetch('https://x/api/stock/counts')).json<{ id: number }[]>()).some((x) => x.id === c!.id)).toBe(false)
  })

  it('tags and edits an expense, and the month total follows', async () => {
    await seedBase(getDb(env.DB))
    const { id } = await (await send('POST', '/api/expenses', { date: '2026-12-06', amount: 150, note: 'ถุง', tag: 'ถุง/บรรจุภัณฑ์' })).json<{ id: number }>()
    expect((await send('PATCH', `/api/expenses/${id}`, { date: '2026-12-07', amount: 200, note: 'ค่าไฟ', tag: 'ไฟ' })).status).toBe(200)
    const list = await (await SELF.fetch('https://x/api/months/2026-12/entries')).json<{ expenses: { id: number; amount: number; tag: string | null }[] }>()
    expect(list.expenses.find((x) => x.id === id)).toMatchObject({ amount: 200, tag: 'ไฟ' })
    expect((await (await SELF.fetch('https://x/api/months/2026-12')).json<{ otherExpenses: number }>()).otherExpenses).toBe(200)
    expect((await send('PATCH', `/api/expenses/${id}`, { date: 'x', amount: 1 })).status).toBe(400)
  })

  it('adds and deletes a sale line on a waiting day, not on a confirmed one', async () => {
    const db = getDb(env.DB)
    await seedBase(db)
    const [p] = await db.insert(products).values({ code: 'NE-777', category: 'NE', name: 'สร้อย', price: 120 }).returning()
    const [r] = await db.insert(dailyReports).values({ businessDate: '2026-11-20', status: 'pending_review', writtenTotal: 240 }).returning()
    const line = await (await send('POST', `/api/review/${r!.id}/lines`, { product: p!.id, qty: 2, unitPrice: 120 })).json<{ id: number; lineTotal: number; needsReview: boolean }>()
    expect(line).toMatchObject({ lineTotal: 240, needsReview: false })
    expect((await send('POST', `/api/review/${r!.id}/lines`, { qty: 0, unitPrice: 120 })).status).toBe(400)
    expect((await send('DELETE', `/api/sale-lines/${line.id}`)).status).toBe(200)
    expect(await db.$count(saleLines)).toBe(0)
    await db.insert(dailyReports).values({ businessDate: '2026-11-21', status: 'confirmed' })
    const [done] = await db.select().from(dailyReports).where(eq(dailyReports.businessDate, '2026-11-21'))
    expect((await send('POST', `/api/review/${done!.id}/lines`, { qty: 1, unitPrice: 10 })).status).toBe(409)
  })

  it('renames staff and edits a rate', async () => {
    await seedBase(getDb(env.DB))
    await env.DB.prepare("INSERT INTO staff (line_user_id, name, active) VALUES ('U-n', 'x', 1)").run()
    expect(await (await send('PATCH', '/api/staff/U-n', { name: ' แม่ ' })).json()).toMatchObject({ name: 'แม่' })
    expect((await send('PATCH', '/api/staff/U-n', { name: '' })).status).toBe(400)
    const rates = await (await SELF.fetch('https://x/api/rates')).json<{ id: number; kind: string; amount: number }[]>()
    const wage = rates.find((r) => r.kind === 'daily_wage')!
    expect(await (await send('PATCH', `/api/rates/${wage.id}`, { amount: 450 })).json()).toMatchObject({ amount: 450 })
    expect((await send('PATCH', `/api/rates/${wage.id}`, { effectiveFromMonth: '2026-13' })).status).toBe(400)
  })
})
