import { rateFor, DEFAULT_RATE_SETTINGS } from '../../domain/rates'
import type { ImportProduct, ImportSupplier } from './parseCsv'
import type { ParsedMonth } from './parseMonthlyReport'

const q = (v: string | number | boolean | null): string => {
  if (v === null) return 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new Error(`Non-integer value ${v}`)
    return String(v)
  }
  return `'${v.replace(/'/g, "''")}'`
}

const IMPORT_NOTE = 'นำเข้าจากรายงานเดือนเดิม'

/**
 * Idempotent SQL for the owner's history: run it any number of times and the rows stay the same.
 * Each open day becomes one confirmed report with a single total line (no product), plus its wage entry.
 */
export function historyToSql(months: ParsedMonth[], products: ImportProduct[], suppliers: ImportSupplier[], importedAt = 0): string {
  const out: string[] = []
  for (const s of suppliers) {
    out.push(`INSERT OR IGNORE INTO suppliers (code, name, type, has_bill, note) VALUES (${q(s.code)}, ${q(s.name)}, ${q(s.type)}, ${q(s.hasBill)}, ${q(s.note)})`)
  }
  for (const p of products) {
    out.push(
      `INSERT OR IGNORE INTO products (code, category, name, name_en, price, supplier, old_codes, active, note) VALUES (${q(p.code)}, ${q(p.category)}, ${q(p.nameTh)}, ${q(p.nameEn || null)}, ${q(p.price)}, ${q(p.supplierCode)}, ${q(p.oldCodes)}, ${q(p.active)}, ${q(p.note)})`,
    )
  }
  for (const m of months) {
    const wage = rateFor(DEFAULT_RATE_SETTINGS, 'daily_wage', m.month)
    for (const d of m.days) {
      const status = d.status === 'closed' ? 'closed' : 'confirmed'
      out.push(
        `INSERT OR IGNORE INTO daily_reports (business_date, status, closed_flag, written_total, confirmed_at, confirmed_by) VALUES (${q(d.date)}, ${q(status)}, ${q(d.status === 'closed')}, ${q(d.status === 'closed' ? null : d.sales)}, ${q(importedAt)}, 'import')`,
      )
      if (d.status === 'closed') continue
      out.push(`INSERT OR IGNORE INTO wage_entries (business_date, amount) VALUES (${q(d.date)}, ${q(wage)})`)
      if (d.sales === 0) continue
      const report = `(SELECT id FROM daily_reports WHERE business_date = ${q(d.date)})`
      out.push(
        `INSERT INTO sale_lines (report, raw_text, qty, unit_price, line_total, payment_method, confidence_pct, resolved_by, needs_review) SELECT ${report}, ${q(IMPORT_NOTE)}, 1, ${q(d.sales)}, ${q(d.sales)}, 'cash', 100, 'owner', 0 WHERE NOT EXISTS (SELECT 1 FROM sale_lines WHERE report = ${report})`,
      )
    }
    for (const b of m.bills) {
      out.push(
        `INSERT INTO purchase_bills (bill_date, paid_month, vendor, total, has_receipt, status, note) SELECT ${q(b.date)}, ${q(m.month)}, ${q(b.vendor)}, ${q(b.total)}, ${q(b.hasReceipt)}, 'confirmed', ${q(IMPORT_NOTE)} WHERE NOT EXISTS (SELECT 1 FROM purchase_bills WHERE bill_date = ${q(b.date)} AND vendor = ${q(b.vendor)} AND total = ${q(b.total)})`,
      )
    }
  }
  return out.join(';\n') + ';\n'
}
