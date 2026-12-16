// Imports the owner's Sep 2026 onward history into D1. Reads real data from SOUVENIR_DATA_DIR (never committed).
//   SOUVENIR_DATA_DIR=/path/to/Souvenir pnpm import:history            -> local D1
//   SOUVENIR_DATA_DIR=/path/to/Souvenir pnpm import:history --remote   -> Cloudflare D1
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { monthlyPnl } from '../src/domain/pnl'
import { DEFAULT_RATE_SETTINGS } from '../src/domain/rates'
import { parseProductsCsv, parseSuppliersCsv } from '../src/worker/import/parseCsv'
import { parseMonthlyReport } from '../src/worker/import/parseMonthlyReport'
import { historyToSql } from '../src/worker/import/toSql'
import { CATEGORY_NAMES } from '../src/worker/db/seed'

const MONTHS = ['2026-09', '2026-10', '2026-11', '2026-12']
const dir = process.env.SOUVENIR_DATA_DIR
if (!dir) throw new Error('Set SOUVENIR_DATA_DIR to the owner data folder')
const target = process.argv.includes('--remote') ? '--remote' : '--local'
const read = (p: string) => readFileSync(join(dir, p), 'utf8')

const months = MONTHS.map((m) => parseMonthlyReport(read(`monthly_reports/${m}.md`), m))
const products = parseProductsCsv(read('inventory/product_list_v2.csv'))
const suppliers = parseSuppliersCsv(read('inventory/suppliers.csv'))

const base = [
  ...Object.entries(CATEGORY_NAMES).map(([code, name]) => `INSERT OR IGNORE INTO categories (code, name) VALUES ('${code}', '${name}')`),
  ...DEFAULT_RATE_SETTINGS.map(
    (r) =>
      `INSERT INTO rate_settings (kind, amount, effective_from_month, months) SELECT '${r.kind}', ${r.amount}, '${r.effectiveFromMonth}', ${r.months ? `'${JSON.stringify(r.months)}'` : 'NULL'} WHERE NOT EXISTS (SELECT 1 FROM rate_settings WHERE kind = '${r.kind}' AND effective_from_month = '${r.effectiveFromMonth}' AND months IS ${r.months ? `'${JSON.stringify(r.months)}'` : 'NULL'})`,
  ),
].join(';\n') + ';\n'

mkdirSync('data-private', { recursive: true })
writeFileSync('data-private/import.sql', base + historyToSql(months, products, suppliers, Date.now()))
execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'souvenir-keeps', target, '--file=data-private/import.sql', '--yes'], { stdio: 'inherit' })

for (const m of months) {
  const pnl = monthlyPnl({ month: m.month, days: m.days, purchases: m.bills.reduce((s, b) => s + b.total, 0), otherExpenses: 0, cardSales: 0, settings: DEFAULT_RATE_SETTINGS })
  console.log(`${m.month}: sales ${pnl.sales}, open days ${pnl.daily.openDays}, purchases ${pnl.purchases}, profit ${pnl.profit}`)
}
