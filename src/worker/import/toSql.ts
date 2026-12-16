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

/** Marks sale lines typed in on the website as a day total, so a later save replaces only them */
export const WEB_NOTE = 'ยอดรวมที่เจ้าของกรอกในเว็บ'
export const IMPORT_NOTE = 'นำเข้าจากรายงานเดือนเดิม'

/**
 * SQL for the owner's history that converges: rerunning it after a report is corrected updates D1 to match.
 * Only rows this import created (marked with IMPORT_NOTE) are replaced.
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
      const closed = d.status === 'closed'
      const report = `(SELECT id FROM daily_reports WHERE business_date = ${q(d.date)})`
      out.push(
        `INSERT INTO daily_reports (business_date, status, closed_flag, written_total, confirmed_at, confirmed_by) VALUES (${q(d.date)}, ${q(closed ? 'closed' : 'confirmed')}, ${q(closed)}, ${q(closed ? null : d.sales)}, ${q(importedAt)}, 'import') ON CONFLICT(business_date) DO UPDATE SET status = excluded.status, closed_flag = excluded.closed_flag, written_total = excluded.written_total`,
      )
      out.push(`DELETE FROM sale_lines WHERE raw_text = ${q(IMPORT_NOTE)} AND report = ${report}`)
      if (closed) {
        out.push(`DELETE FROM wage_entries WHERE business_date = ${q(d.date)}`)
        continue
      }
      out.push(`INSERT INTO wage_entries (business_date, amount) VALUES (${q(d.date)}, ${q(wage)}) ON CONFLICT(business_date) DO UPDATE SET amount = excluded.amount`)
      if (d.sales === 0) continue
      out.push(
        `INSERT INTO sale_lines (report, raw_text, qty, unit_price, line_total, payment_method, confidence_pct, resolved_by, needs_review) VALUES (${report}, ${q(IMPORT_NOTE)}, 1, ${q(d.sales)}, ${q(d.sales)}, 'cash', 100, 'owner', 0)`,
      )
    }
    out.push(`DELETE FROM purchase_bills WHERE paid_month = ${q(m.month)} AND note = ${q(IMPORT_NOTE)}`)
    for (const b of m.bills) {
      out.push(
        `INSERT INTO purchase_bills (bill_date, paid_month, vendor, total, has_receipt, status, note) VALUES (${q(b.date)}, ${q(m.month)}, ${q(b.vendor)}, ${q(b.total)}, ${q(b.hasReceipt)}, 'confirmed', ${q(IMPORT_NOTE)})`,
      )
    }
  }
  return out.join(';\n') + ';\n'
}

type ReadLine = { rawText: string; rawTextTh: string | null; qty: number; unitPrice: number; lineTotal: number; paymentMethod: string; product: number | null; confidence: number; candidates: { productId: number; confidence: number }[]; resolvedBy: string | null; needsReview: boolean }

/**
 * SQL that files a reading done outside the Worker (Claude on the owner's Mac) the same way readReport does:
 * replaces earlier read lines, keeps web/import totals, sends the day to review. A confirmed or closed day is left alone.
 */
export function readToSql(reportId: number, written: { writtenTotal: number | null; writtenWage: number | null; writtenNet: number | null }, lines: ReadLine[]): string {
  const open = `(SELECT status FROM daily_reports WHERE id = ${q(reportId)}) NOT IN ('confirmed', 'closed')`
  const out = [`DELETE FROM sale_lines WHERE report = ${q(reportId)} AND raw_text NOT IN (${q(WEB_NOTE)}, ${q(IMPORT_NOTE)}) AND ${open}`]
  for (const l of lines) {
    out.push(
      `INSERT INTO sale_lines (report, product, raw_text, raw_text_th, qty, unit_price, line_total, payment_method, confidence_pct, candidates, resolved_by, needs_review) SELECT ${[reportId, l.product, l.rawText, l.rawTextTh, l.qty, l.unitPrice, l.lineTotal, l.paymentMethod, l.confidence, JSON.stringify(l.candidates), l.resolvedBy, l.needsReview].map(q).join(', ')} WHERE ${open}`,
    )
  }
  out.push(`UPDATE daily_reports SET status = 'pending_review', written_total = ${q(written.writtenTotal)}, written_wage = ${q(written.writtenWage)}, written_net = ${q(written.writtenNet)} WHERE id = ${q(reportId)} AND ${open}`)
  return out.join(';\n') + ';\n'
}
