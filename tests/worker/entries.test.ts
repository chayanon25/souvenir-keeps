import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

const month = async (m: string) => (await SELF.fetch(`https://x/api/months/${m}`)).json<{ sales: number; purchases: number; otherExpenses: number; profit: number; daily: { openDays: number } }>()

describe('owner data entry', () => {
  it('saves a day total, replaces it on save again, and deletes it', async () => {
    await seedBase(getDb(env.DB))
    expect((await send('PUT', '/api/days/2026-12-03', { sales: 1200 })).status).toBe(200)
    expect((await send('PUT', '/api/days/2026-12-03', { sales: 900 })).status).toBe(200)
    let m = await month('2026-12')
    expect(m.sales).toBe(900)
    expect(m.daily.openDays).toBe(1)
    expect((await send('DELETE', '/api/days/2026-12-03')).status).toBe(200)
    m = await month('2026-12')
    expect(m.sales).toBe(0)
    expect(m.daily.openDays).toBe(0)
  })

  it('adds and deletes bills and other expenses, and lists them for the month', async () => {
    await seedBase(getDb(env.DB))
    const bill = await (await send('POST', '/api/bills', { date: '2026-12-05', vendor: 'ร้านส่ง A', total: 2500, hasReceipt: true })).json<{ id: number }>()
    await send('POST', '/api/expenses', { date: '2026-12-06', amount: 150, note: 'ถุง' })
    let m = await month('2026-12')
    expect(m.purchases).toBe(2500)
    expect(m.otherExpenses).toBe(150)
    const list = await (await SELF.fetch('https://x/api/months/2026-12/entries')).json<{ bills: { id: number; vendor: string }[]; expenses: { id: number }[] }>()
    expect(list.bills.map((b) => b.vendor)).toEqual(['ร้านส่ง A'])
    expect((await send('DELETE', `/api/bills/${bill.id}`)).status).toBe(200)
    expect((await send('DELETE', `/api/expenses/${list.expenses[0]!.id}`)).status).toBe(200)
    m = await month('2026-12')
    expect(m.purchases).toBe(0)
    expect(m.otherExpenses).toBe(0)
  })

  it('rejects bad input', async () => {
    expect((await send('PUT', '/api/days/2026-02-30', { sales: 100 })).status).toBe(400)
    expect((await send('PUT', '/api/days/2026-12-03', { sales: -1 })).status).toBe(400)
    expect((await send('PUT', '/api/days/2026-12-03', { sales: 1.5 })).status).toBe(400)
    expect((await send('POST', '/api/bills', { date: '2026-12-05', vendor: '', total: 100 })).status).toBe(400)
    expect((await send('POST', '/api/expenses', { date: 'x', amount: 100 })).status).toBe(400)
    expect((await send('DELETE', '/api/bills/abc')).status).toBe(400)
  })
})
