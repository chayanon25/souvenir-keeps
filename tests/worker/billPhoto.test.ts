import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { billReadToSql, BILL_UNREAD } from '@/worker/import/toSql'

const upload = (bytes: Uint8Array<ArrayBuffer>, type = 'image/jpeg') => SELF.fetch('https://x/api/bills/photo', { method: 'POST', headers: { 'content-type': type }, body: bytes })
const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const entries = async (m: string) => (await SELF.fetch(`https://x/api/months/${m}/entries`)).json<{ bills: { id: number; status: string; vendor: string; total: number; imageIds: number[] }[] }>()
const purchases = async (m: string) => (await (await SELF.fetch(`https://x/api/months/${m}`)).json<{ purchases: number }>()).purchases
const run = (sql: string) => env.DB.batch(sql.split(';\n').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)))

describe('bill photos', () => {
  it('upload makes a draft that does not count, Claude fills it, owner confirms it into the month', async () => {
    await seedBase(getDb(env.DB))
    const r = await upload(new Uint8Array([1, 2, 3]))
    expect(r.status).toBe(200)
    const { id, month } = await r.json<{ id: number; month: string }>()
    let bill = (await entries(month)).bills.find((b) => b.id === id)!
    expect(bill).toMatchObject({ status: 'draft', vendor: BILL_UNREAD })
    expect(bill.imageIds).toHaveLength(1)
    expect((await SELF.fetch(`https://x/api/images/${bill.imageIds[0]}`)).status).toBe(200)
    expect(await purchases(month)).toBe(0)

    await run(billReadToSql(id, { billDate: '2026-12-09', vendor: "P'Off", total: 1450, hasReceipt: true }))
    bill = (await entries('2026-12')).bills.find((b) => b.id === id)!
    expect(bill).toMatchObject({ status: 'draft', vendor: "P'Off", total: 1450 })
    expect(await purchases('2026-12')).toBe(0)

    expect((await send('PUT', `/api/bills/${id}`, { date: '2026-12-09', vendor: "P'Off", total: 1500, hasReceipt: true })).status).toBe(200)
    expect(await purchases('2026-12')).toBe(1500)
    // a confirmed bill is never overwritten by a late read
    await run(billReadToSql(id, { billDate: '2026-12-09', vendor: 'x', total: 1, hasReceipt: true }))
    expect((await entries('2026-12')).bills.find((b) => b.id === id)).toMatchObject({ status: 'confirmed', total: 1500 })
  })

  it('refuses the same photo twice and anything that is not an image', async () => {
    await seedBase(getDb(env.DB))
    expect((await upload(new Uint8Array([9, 9]))).status).toBe(200)
    expect((await upload(new Uint8Array([9, 9]))).status).toBe(409)
    expect((await upload(new Uint8Array([1]), 'text/plain')).status).toBe(400)
  })
  it('deletes a photo bill with its image', async () => {
    const r = await upload(new Uint8Array([9, 8, 7, 6]))
    const { id, month } = await r.json<{ id: number; month: string }>()
    expect((await send('DELETE', `/api/bills/${id}`)).status).toBe(200)
    expect((await entries(month)).bills.find((b) => b.id === id)).toBeUndefined()
    expect(await env.DB.prepare('SELECT count(*) AS n FROM images WHERE bill_id = ?').bind(id).first('n')).toBe(0)
  })
})
