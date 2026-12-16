import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { staff } from '@/worker/db/schema'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

type Product = { id: number; code: string; name: string; price: number | null; completeness: string; aliases: string[] }

describe('products', () => {
  it('adds a product with only category and name, giving the next free code', async () => {
    await seedBase(getDb(env.DB))
    const a = await (await send('POST', '/api/products', { category: 'BR', name: 'กำไลหิน' })).json<Product>()
    const b = await (await send('POST', '/api/products', { category: 'BR', name: 'กำไลเชือก', price: 50 })).json<Product>()
    expect([a.code, b.code]).toEqual(['BR-001', 'BR-002'])
    expect(a.completeness).toBe('minimal')
    expect(b.completeness).toBe('partial')
    const list = await (await SELF.fetch('https://x/api/products')).json<{ products: Product[]; categories: { code: string }[] }>()
    expect(list.products.map((p) => p.code)).toEqual(['BR-001', 'BR-002'])
    expect(list.categories.length).toBe(14)
  })

  it('edits a product and recomputes completeness', async () => {
    await seedBase(getDb(env.DB))
    const a = await (await send('POST', '/api/products', { category: 'MG', name: 'แม่เหล็ก' })).json<Product>()
    const res = await send('PATCH', `/api/products/${a.id}`, { price: 100, unitCost: 40, supplier: null, aliases: ['แม่เหล็กช้าง'] })
    const p = await res.json<Product>()
    expect(p.code).toBe(a.code)
    expect(p.price).toBe(100)
    expect(p.aliases).toEqual(['แม่เหล็กช้าง'])
    expect(p.completeness).toBe('partial')
  })

  it('moves a product to another category: new code, old code kept as a nickname and never reused', async () => {
    await seedBase(getDb(env.DB))
    const a = await (await send('POST', '/api/products', { category: 'TY', name: 'ของเล่น' })).json<Product>()
    const moved = await (await send('PATCH', `/api/products/${a.id}`, { category: 'NE' })).json<Product & { category: string }>()
    expect([moved.code, moved.category]).toEqual(['NE-001', 'NE'])
    expect(moved.aliases).toEqual([a.code])
    const b = await (await send('POST', '/api/products', { category: 'TY', name: 'ของเล่น 2' })).json<Product>()
    expect(b.code).not.toBe(a.code)
    expect((await send('PATCH', `/api/products/${a.id}`, { category: 'ZZ' })).status).toBe(400)
  })

  it('changes a code by hand: category follows the prefix, old code kept as a nickname, taken or bad codes refused', async () => {
    await seedBase(getDb(env.DB))
    const a = await (await send('POST', '/api/products', { category: 'FA', name: 'พัด' })).json<Product>()
    const b = await (await send('POST', '/api/products', { category: 'FA', name: 'พัด 2' })).json<Product>()
    const p = await (await send('PATCH', `/api/products/${a.id}`, { code: 'gn-777', category: 'FA' })).json<Product & { category: string }>()
    expect([p.code, p.category, p.aliases]).toEqual(['GN-777', 'GN', [a.code]])
    expect((await send('PATCH', `/api/products/${b.id}`, { code: 'GN-777' })).status).toBe(409)
    expect((await send('PATCH', `/api/products/${b.id}`, { code: a.code })).status).toBe(409)
    expect((await send('PATCH', `/api/products/${b.id}`, { code: 'GN-77' })).status).toBe(400)
    expect((await send('PATCH', `/api/products/${b.id}`, { code: 'ZZ-001' })).status).toBe(400)
    const back = await (await send('PATCH', `/api/products/${a.id}`, { code: a.code })).json<Product>()
    expect([back.code, back.aliases]).toEqual([a.code, ['GN-777']])
  })

  it('deletes a product that was never used, refuses one with stock or sales history', async () => {
    await seedBase(getDb(env.DB))
    const a = await (await send('POST', '/api/products', { category: 'WD', name: 'ลบได้' })).json<Product>()
    expect((await send('DELETE', `/api/products/${a.id}`)).status).toBe(200)
    const list = await (await SELF.fetch('https://x/api/products')).json<{ products: Product[] }>()
    expect(list.products.some((p) => p.id === a.id)).toBe(false)
    const b = await (await send('POST', '/api/products', { category: 'WD', name: 'นับสต็อกแล้ว' })).json<Product>()
    expect((await send('POST', '/api/stock/counts', { date: '2026-12-01', counts: [{ product: b.id, qty: 3 }] })).status).toBe(200)
    expect((await send('DELETE', `/api/products/${b.id}`)).status).toBe(409)
    expect((await send('DELETE', '/api/products/99999')).status).toBe(404)
  })

  it('rejects a missing name, unknown category, bad price, or unknown product', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('POST', '/api/products', { category: 'BR', name: ' ' })).status).toBe(400)
    expect((await send('POST', '/api/products', { category: 'ZZ', name: 'x' })).status).toBe(400)
    expect((await send('POST', '/api/products', { category: 'BR', name: 'x', price: -5 })).status).toBe(400)
    expect((await send('PATCH', '/api/products/9999', { price: 5 })).status).toBe(404)
  })
})

describe('categories', () => {
  it('adds, renames and deletes an unused category', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('POST', '/api/categories', { code: 'KC', name: 'Keychain' })).status).toBe(200)
    const p = await (await send('POST', '/api/products', { category: 'KC', name: 'พวงกุญแจ' })).json<Product>()
    expect(p.code).toBe('KC-001')
    expect((await send('PATCH', '/api/categories/KC', { name: 'Key chain' })).status).toBe(200)
    const list = await (await SELF.fetch('https://x/api/products')).json<{ categories: { code: string; name: string }[] }>()
    expect(list.categories.find((c) => c.code === 'KC')?.name).toBe('Key chain')
    expect((await send('DELETE', '/api/categories/KC')).status).toBe(409)
    expect((await send('POST', '/api/categories', { code: 'ZZ', name: 'Test' })).status).toBe(200)
    expect((await send('DELETE', '/api/categories/ZZ')).status).toBe(200)
  })

  it('rejects a bad or duplicate code and an empty name', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('POST', '/api/categories', { code: 'br', name: 'x' })).status).toBe(400)
    expect((await send('POST', '/api/categories', { code: 'ABC', name: 'x' })).status).toBe(400)
    expect((await send('POST', '/api/categories', { code: 'BR', name: 'x' })).status).toBe(409)
    expect((await send('POST', '/api/categories', { code: 'QQ', name: ' ' })).status).toBe(400)
    expect((await send('PATCH', '/api/categories/NOPE', { name: 'x' })).status).toBe(404)
  })
})

describe('rate settings', () => {
  it('adds a new rate that changes the monthly P&L, and refuses a clashing one', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('POST', '/api/rates', { kind: 'daily_wage', amount: 450, effectiveFromMonth: '2027-01', months: null })).status).toBe(200)
    expect((await send('POST', '/api/rates', { kind: 'daily_wage', amount: 500, effectiveFromMonth: '2027-01', months: [1] })).status).toBe(409)
    await send('PUT', '/api/days/2027-01-02', { sales: 1000 })
    const m = await (await SELF.fetch('https://x/api/months/2027-01')).json<{ wages: number }>()
    expect(m.wages).toBe(450)
    const rates = await (await SELF.fetch('https://x/api/rates')).json<{ id: number; amount: number }[]>()
    const added = rates.find((r) => r.amount === 450)!
    expect((await send('DELETE', `/api/rates/${added.id}`)).status).toBe(200)
    expect(((await (await SELF.fetch('https://x/api/months/2027-01')).json()) as { wages: number }).wages).toBe(400)
  })

  it('rejects bad rate input', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('POST', '/api/rates', { kind: 'bonus', amount: 1, effectiveFromMonth: '2027-01', months: null })).status).toBe(400)
    expect((await send('POST', '/api/rates', { kind: 'rent', amount: 1, effectiveFromMonth: '2027-13', months: null })).status).toBe(400)
    expect((await send('POST', '/api/rates', { kind: 'rent', amount: 1, effectiveFromMonth: '2027-01', months: [0, 13] })).status).toBe(400)
    expect((await send('POST', '/api/rates', { kind: 'card_fee_pct', amount: 101, effectiveFromMonth: '2027-01', months: null })).status).toBe(400)
  })
})

describe('audit log', () => {
  it('records adds, edits and deletes with before and after', async () => {
    await seedBase(getDb(env.DB))
    await send('PUT', '/api/days/2026-12-03', { sales: 1200 })
    await send('PUT', '/api/days/2026-12-03', { sales: 900 })
    const bill = await (await send('POST', '/api/bills', { date: '2026-12-05', vendor: 'A', total: 100 })).json<{ id: number }>()
    await send('DELETE', `/api/bills/${bill.id}`)
    const log = await (await SELF.fetch('https://x/api/audit')).json<{ tableName: string; action: string; before: unknown; after: unknown; by: string }[]>()
    expect(log.slice(0, 4).map((e) => `${e.tableName}:${e.action}`)).toEqual(['purchase_bills:delete', 'purchase_bills:insert', 'daily_reports:update', 'daily_reports:insert'])
    expect(log[2]).toMatchObject({ before: { sales: 1200 }, after: { sales: 900 }, by: 'dev' })
  })
})

describe('staff', () => {
  it('lists LINE senders and turns their access on and off', async () => {
    await getDb(env.DB).insert(staff).values({ lineUserId: 'U-admin', name: 'น้อง', active: false })
    expect((await (await send('GET', '/api/staff')).json<{ lineUserId: string }[]>()).some((s) => s.lineUserId === 'U-admin')).toBe(true)
    expect(await (await send('PATCH', '/api/staff/U-admin', { active: true })).json()).toMatchObject({ active: true })
    expect(await (await send('PATCH', '/api/staff/U-admin', { active: false })).json()).toMatchObject({ active: false })
    expect((await send('PATCH', '/api/staff/U-admin', { active: 'yes' })).status).toBe(400)
    expect((await send('PATCH', '/api/staff/U-none', { active: true })).status).toBe(404)
  })
})

describe('month closing', () => {
  it('locks a closed month until the owner reopens it with a reason', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('PUT', '/api/days/2026-11-03', { sales: 500 })).status).toBe(200)
    expect((await send('POST', '/api/months/2026-11/close')).status).toBe(200)
    expect(await (await send('GET', '/api/months/2026-11')).json()).toMatchObject({ closed: true })
    expect((await send('PUT', '/api/days/2026-11-03', { sales: 600 })).status).toBe(409)
    expect((await send('POST', '/api/bills', { date: '2026-11-04', vendor: 'x', total: 10 })).status).toBe(409)
    expect((await send('POST', '/api/expenses', { date: '2026-11-04', amount: 10 })).status).toBe(409)
    expect((await send('POST', '/api/months/2026-11/reopen', {})).status).toBe(400)
    expect((await send('POST', '/api/months/2026-11/reopen', { reason: 'ยอดวันที่ 3 ผิด' })).status).toBe(200)
    expect((await send('PUT', '/api/days/2026-11-03', { sales: 600 })).status).toBe(200)
    expect((await send('POST', '/api/months/2026-11/reopen', { reason: 'again' })).status).toBe(409)
  })

  it('refuses to close while a day waits for review or a bill photo is still a draft', async () => {
    await seedBase(getDb(env.DB))
    await env.DB.prepare("INSERT INTO daily_reports (business_date, status) VALUES ('2026-10-05', 'pending_review')").run()
    const r = await send('POST', '/api/months/2026-10/close')
    expect(r.status).toBe(409)
    expect((await r.json<{ error: string }>()).error).toContain('2026-10-05')
    await env.DB.prepare("UPDATE daily_reports SET status = 'confirmed' WHERE business_date = '2026-10-05'").run()
    await env.DB.prepare("INSERT INTO purchase_bills (bill_date, paid_month, vendor, total, status) VALUES ('2026-10-07', '2026-10', '(รออ่าน)', 0, 'draft')").run()
    expect((await send('POST', '/api/months/2026-10/close')).status).toBe(409)
  })

  it('shows the figures as they were at closing, even if rates change later', async () => {
    await seedBase(getDb(env.DB))
    await send('PUT', '/api/days/2026-09-03', { sales: 5000 })
    await send('POST', '/api/months/2026-09/close')
    const before = await (await send('GET', '/api/months/2026-09')).json<{ profit: number }>()
    await env.DB.prepare("UPDATE rate_settings SET amount = amount + 1000 WHERE kind = 'rent'").run()
    expect(await (await send('GET', '/api/months/2026-09')).json()).toMatchObject({ profit: before.profit, closed: true })
    const list = await (await send('GET', '/api/months?to=2026-09')).json<{ month: string; profit: number }[]>()
    expect(list.find((m) => m.month === '2026-09')?.profit).toBe(before.profit)
  })
})
