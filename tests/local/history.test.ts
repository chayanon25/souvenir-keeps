// Runs only on the owner's machine, against the real reports (never committed to this repo):
//   SOUVENIR_DATA_DIR=/path/to/Souvenir pnpm vitest run tests/local
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isValidCode } from '@/domain/codes'
import { monthlyPnl } from '@/domain/pnl'
import { DEFAULT_RATE_SETTINGS } from '@/domain/rates'
import { parseProductsCsv, parseSuppliersCsv } from '@/worker/import/parseCsv'
import { parseMonthlyReport } from '@/worker/import/parseMonthlyReport'

const dir = process.env.SOUVENIR_DATA_DIR

describe.skipIf(!dir)('real history (local only)', () => {
  const read = (p: string) => readFileSync(join(dir!, p), 'utf8')

  it.each([
    ['2026-09', 5379],
    ['2026-10', 10080],
    ['2026-11', 8563],
  ])('%s profit matches the owner report', (month, profit) => {
    const m = parseMonthlyReport(read(`monthly_reports/${month}.md`), month)
    const pnl = monthlyPnl({
      month,
      days: m.days,
      purchases: m.bills.reduce((s, b) => s + b.total, 0),
      otherExpenses: 0,
      cardSales: 0,
      settings: DEFAULT_RATE_SETTINGS,
    })
    expect(pnl.profit).toBe(profit)
  })

  it('product list has 54 valid codes and suppliers parse', () => {
    const products = parseProductsCsv(read('inventory/product_list_v2.csv'))
    expect(products).toHaveLength(54)
    expect(products.every((p) => isValidCode(p.code))).toBe(true)
    const supplierCodes = parseSuppliersCsv(read('inventory/suppliers.csv')).map((s) => s.code)
    expect(products.every((p) => p.supplierCode === null || supplierCodes.includes(p.supplierCode))).toBe(true)
  })
})
