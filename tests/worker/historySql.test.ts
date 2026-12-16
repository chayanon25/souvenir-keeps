import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { loadMonthInput, seedBase } from '@/worker/db/seed'
import { historyToSql } from '@/worker/import/toSql'
import { monthlyPnl } from '@/domain/pnl'
import type { ParsedMonth } from '@/worker/import/parseMonthlyReport'

const months: ParsedMonth[] = [
  {
    month: '2026-11',
    days: [
      { date: '2026-11-01', status: 'confirmed', sales: 3040 },
      { date: '2026-11-02', status: 'confirmed', sales: 0 },
      { date: '2026-11-03', status: 'closed', sales: 0 },
    ],
    bills: [{ date: '2026-11-08', vendor: "P'Test's shop", total: 900, hasReceipt: true }],
  },
]
const products = [{ code: 'BR-001', category: 'BR', nameTh: 'กำไล', nameEn: 'Bracelet', price: 100, supplierCode: 'MAKER-1', oldCodes: null, active: true, note: null, aliases: [] }]
const suppliers = [{ code: 'MAKER-1', name: 'Maker', type: 'self_made' as const, hasBill: false, note: null }]

async function run(sql: string) {
  const statements = sql.split(';\n').map((s) => s.trim()).filter(Boolean)
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)))
}

async function count(table: string) {
  return (await env.DB.prepare(`select count(*) as n from ${table}`).first<{ n: number }>())!.n
}

describe('historyToSql', () => {
  it('imports the same data twice without duplicates and keeps the P&L', async () => {
    const db = getDb(env.DB)
    await seedBase(db)
    const sql = historyToSql(months, products, suppliers)
    await run(sql)
    await run(sql)
    expect(await count('daily_reports')).toBe(3)
    expect(await count('sale_lines')).toBe(1)
    expect(await count('purchase_bills')).toBe(1)
    expect(await count('products')).toBe(1)
    expect(await count('wage_entries')).toBe(2)
    const pnl = monthlyPnl(await loadMonthInput(db, '2026-11'))
    expect(pnl.sales).toBe(3040)
    expect(pnl.wages).toBe(800)
    expect(pnl.purchases).toBe(900)
  })

  it('converges to a corrected report and keeps identical bills', async () => {
    const db = getDb(env.DB)
    await seedBase(db)
    await run(historyToSql(months, products, suppliers))
    const fixed: ParsedMonth[] = [{
      ...months[0]!,
      days: [{ date: '2026-11-01', status: 'confirmed', sales: 3500 }, { date: '2026-11-02', status: 'closed', sales: 0 }, { date: '2026-11-03', status: 'closed', sales: 0 }],
      bills: [{ date: '2026-11-08', vendor: 'A', total: 500, hasReceipt: false }, { date: '2026-11-08', vendor: 'A', total: 500, hasReceipt: false }],
    }]
    await run(historyToSql(fixed, products, suppliers))
    await run(historyToSql(fixed, products, suppliers))
    const pnl = monthlyPnl(await loadMonthInput(db, '2026-11'))
    expect(pnl.sales).toBe(3500)
    expect(pnl.wages).toBe(400)
    expect(pnl.purchases).toBe(1000)
    expect(await count('wage_entries')).toBe(1)
  })
})
