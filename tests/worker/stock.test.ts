import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'
import { billReadToSql } from '@/worker/import/toSql'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const run = (sql: string) => env.DB.batch(sql.split(';\n').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)))
type Line = { rawText: string; product: number | null; qty: number; unitCost: number }
type Bill = { id: number; status: string; lines: Line[] }
const bills = async (m: string) => (await (await SELF.fetch(`https://x/api/months/${m}/entries`)).json<{ bills: Bill[] }>()).bills
type Row = { product: number; code: string; received: number; sold: number; onHand: number | null; lastCount: { date: string; qty: number } | null }
const stock = async () => (await (await SELF.fetch('https://x/api/stock')).json<{ rows: Row[] }>()).rows

async function setup() {
  await seedBase(getDb(env.DB))
  const mg = await (await send('POST', '/api/products', { category: 'MG', name: 'แม่เหล็ก', price: 100 })).json<{ id: number; code: string }>()
  const br = await (await send('POST', '/api/products', { category: 'BR', name: 'กำไล', price: 100, unitCost: 30 })).json<{ id: number; code: string }>()
  const bill = await (await SELF.fetch('https://x/api/bills/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([Math.random() * 255, 1, 2]) })).json<{ id: number }>()
  return { mg, br, bill: bill.id }
}

describe('bill lines and stock', () => {
  it('Claude reads bill lines, matching codes it is sure of; a confirmed bill is not re-read', async () => {
    const { mg, bill } = await setup()
    await run(billReadToSql(bill, { billDate: '2026-12-09', vendor: "P'Off", total: 500, hasReceipt: true, lines: [{ text: 'Mag ช้าง', code: mg.code, qty: 10, unitCost: 40 }, { text: 'ถุง', code: null, qty: 1, unitCost: 100 }, { text: 'xx', code: 'ZZ-999', qty: 1, unitCost: 0 }] }))
    const [b] = (await bills('2026-12')).filter((x) => x.id === bill)
    expect(b!.lines).toEqual([
      { id: expect.any(Number), rawText: 'Mag ช้าง', product: mg.id, qty: 10, unitCost: 40 },
      { id: expect.any(Number), rawText: 'ถุง', product: null, qty: 1, unitCost: 100 },
      { id: expect.any(Number), rawText: 'xx', product: null, qty: 1, unitCost: 0 },
    ])
  })

  it('confirming with lines replaces them, fills empty unit costs only, and counts stock received', async () => {
    const { mg, br, bill } = await setup()
    const lines = [{ rawText: 'Mag', product: mg.id, qty: 10, unitCost: 40 }, { rawText: 'กำไล', product: br.id, qty: 5, unitCost: 35 }, { rawText: 'ถุง', product: null, qty: 1, unitCost: 100 }]
    expect((await send('PUT', `/api/bills/${bill}`, { date: '2026-12-09', vendor: 'ร้าน', total: 675, hasReceipt: true, lines: [{ ...lines[0], product: 999999 }] })).status).toBe(400)
    expect((await send('PUT', `/api/bills/${bill}`, { date: '2026-12-09', vendor: 'ร้าน', total: 675, hasReceipt: true, lines })).status).toBe(200)
    expect((await bills('2026-12')).find((x) => x.id === bill)!.lines.map((l) => l.qty)).toEqual([10, 5, 1])
    const prods = (await (await SELF.fetch('https://x/api/products')).json<{ products: { id: number; unitCost: number | null }[] }>()).products
    expect(prods.find((p) => p.id === mg.id)!.unitCost).toBe(40)
    expect(prods.find((p) => p.id === br.id)!.unitCost).toBe(30)
    expect((await stock()).find((r) => r.product === mg.id)).toMatchObject({ code: mg.code, received: 10, sold: 0, onHand: null })
  })

  it('a count sets on hand; later sales and bills move it; bad counts are refused', async () => {
    const { mg, bill } = await setup()
    await send('PUT', `/api/bills/${bill}`, { date: '2026-12-09', vendor: 'ร้าน', total: 400, hasReceipt: true, lines: [{ rawText: 'Mag', product: mg.id, qty: 10, unitCost: 40 }] })
    expect((await send('POST', '/api/stock/counts', { date: '2026-12-10', counts: [{ product: mg.id, qty: 8 }] })).status).toBe(200)
    const r = await env.DB.prepare("INSERT INTO daily_reports (business_date, status) VALUES ('2026-12-11', 'confirmed') RETURNING id").first<number>('id')
    await env.DB.prepare('INSERT INTO sale_lines (report, product, raw_text, qty, unit_price, line_total) VALUES (?, ?, ?, 3, 100, 300)').bind(r, mg.id, 'MG').run()
    expect((await stock()).find((x) => x.product === mg.id)).toMatchObject({ sold: 3, lastCount: { date: '2026-12-10', qty: 8 }, onHand: 5 })
    expect((await send('POST', '/api/stock/counts', { date: '2026-12-10', counts: [{ product: mg.id, qty: -1 }] })).status).toBe(400)
    expect((await send('POST', '/api/stock/counts', { date: 'x', counts: [] })).status).toBe(400)
  })
})
