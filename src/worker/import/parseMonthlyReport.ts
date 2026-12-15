import type { DayInput } from '../../domain/daily'
import { parseBaht, stripBold, tableAfterHeading } from './markdownTable'

export interface ParsedBill {
  date: string
  vendor: string
  total: number
  hasReceipt: boolean
}

export interface ParsedMonth {
  month: string
  days: DayInput[]
  bills: ParsedBill[]
}

const isTotalRow = (row: string[]) => stripBold(row[0] ?? '') === 'รวม'

function dayDate(month: string, cell: string): string {
  const day = Number(/^\d{1,2}/.exec(stripBold(cell))?.[0])
  if (!day) throw new Error(`Bad day cell: "${cell}"`)
  return `${month}-${String(day).padStart(2, '0')}`
}

function column(header: string[], name: string): number {
  const i = header.findIndex((h) => h.startsWith(name))
  if (i === -1) throw new Error(`Missing column "${name}" in ${header.join(' | ')}`)
  return i
}

/** Reads the daily sales table and the bills table of one owner monthly report. A "-" sales cell means the shop was closed. */
export function parseMonthlyReport(markdown: string, month: string): ParsedMonth {
  const daily = tableAfterHeading(markdown, 'ยอดขายรายวัน')
  if (!daily) throw new Error(`No daily sales table in report for ${month}`)
  const [dailyHeader, ...dailyRows] = daily
  const dateCol = column(dailyHeader!, 'วันที่')
  const salesCol = column(dailyHeader!, 'ยอดขาย')
  const days: DayInput[] = dailyRows
    .filter((r) => !isTotalRow(r))
    .map((r) => {
      const sales = parseBaht(r[salesCol] ?? '')
      return sales === null
        ? { date: dayDate(month, r[dateCol]!), status: 'closed' as const, sales: 0 }
        : { date: dayDate(month, r[dateCol]!), status: 'confirmed' as const, sales }
    })

  const billTable = tableAfterHeading(markdown, 'บิลซื้อสินค้า')
  const bills: ParsedBill[] = []
  if (billTable) {
    const [h, ...rows] = billTable
    const d = column(h!, 'วันที่')
    const v = column(h!, 'ร้าน')
    const t = column(h!, 'ยอดเงิน')
    for (const r of rows) {
      if (isTotalRow(r)) continue
      const total = parseBaht(r[t] ?? '')
      if (total === null) continue
      bills.push({ date: dayDate(month, r[d]!), vendor: stripBold(r[v] ?? ''), total, hasReceipt: !r.some((c) => c.includes('ไม่มีบิล')) })
    }
  }
  return { month, days, bills }
}
