import { resolutionFor } from './review'

/** What an AI reader returns for one day's photos and messages, after checking. */
export interface AiReport {
  businessDate: string | null
  writtenTotal: number | null
  writtenWage: number | null
  writtenNet: number | null
  lines: AiLine[]
}

export interface AiLine {
  rawText: string
  /** Thai translation of rawText, null if the AI gave none */
  rawTextTh: string | null
  qty: number
  unitPrice: number
  paymentMethod: 'cash' | 'transfer' | 'card'
  productCode: string | null
  /** 0-1 */
  confidence: number
  candidateCodes: string[]
}

const PAYMENTS = ['cash', 'transfer', 'card'] as const

const bad = (what: string): never => {
  throw new Error(`AI reply: ${what}`)
}
const wholeBaht = (v: unknown, what: string) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : bad(what))
const optBaht = (v: unknown, what: string) => (v === null || v === undefined ? null : wholeBaht(v, what))

/** Checks the AI's JSON. Anything that does not fit is refused so the day goes to "read failed", never half-filled. */
export function parseAiReport(json: unknown): AiReport {
  const o = (json ?? {}) as Record<string, unknown>
  if (!Array.isArray(o.lines)) bad('lines missing')
  const date = o.business_date
  if (date !== null && date !== undefined && (typeof date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date))) bad('business_date')
  return {
    businessDate: (date as string | undefined) ?? null,
    writtenTotal: optBaht(o.written_total, 'written_total'),
    writtenWage: optBaht(o.written_wage, 'written_wage'),
    writtenNet: o.written_net === null || o.written_net === undefined ? null : Number.isInteger(o.written_net) ? (o.written_net as number) : bad('written_net'),
    lines: (o.lines as Record<string, unknown>[]).map((l, i) => ({
      rawText: typeof l.raw_text === 'string' && l.raw_text.trim() ? l.raw_text.trim() : bad(`line ${i} raw_text`),
      rawTextTh: typeof l.raw_text_th === 'string' && l.raw_text_th.trim() ? l.raw_text_th.trim() : null,
      qty: Number.isInteger(l.qty) && (l.qty as number) > 0 ? (l.qty as number) : bad(`line ${i} qty`),
      unitPrice: wholeBaht(l.unit_price, `line ${i} unit_price`),
      paymentMethod: (PAYMENTS as readonly unknown[]).includes(l.payment_method) ? (l.payment_method as AiLine['paymentMethod']) : 'cash',
      productCode: typeof l.product_code === 'string' && l.product_code ? l.product_code : null,
      confidence: Math.min(1, Math.max(0, typeof l.confidence === 'number' ? l.confidence : 0)),
      candidateCodes: Array.isArray(l.candidates) ? l.candidates.filter((c): c is string => typeof c === 'string') : [],
    })),
  }
}

type CatalogItem = { id: number; code: string }

/** Rows for sale_lines: sure and known codes are set by the AI, everything else waits for staff or owner. */
export function toSaleLines(report: AiReport, catalog: CatalogItem[]) {
  const idOf = (code: string | null) => catalog.find((p) => p.code === code)?.id ?? null
  return report.lines.map((l) => {
    const known = idOf(l.productCode)
    const candidateIds = [...new Set([l.productCode, ...l.candidateCodes].map(idOf).filter((id): id is number => id !== null))]
    const sure = resolutionFor({ productId: known === null ? null : String(known), qty: l.qty, unitPrice: l.unitPrice, confidence: l.confidence, candidateCount: candidateIds.length }) === 'auto'
    return {
      rawText: l.rawText,
      rawTextTh: l.rawTextTh,
      qty: l.qty,
      unitPrice: l.unitPrice,
      lineTotal: l.qty * l.unitPrice,
      paymentMethod: l.paymentMethod,
      product: sure ? known : null,
      confidence: Math.round(l.confidence * 100),
      candidates: sure ? [] : candidateIds.slice(0, 3).map((productId) => ({ productId, confidence: productId === known ? Math.round(l.confidence * 100) : 0 })),
      resolvedBy: sure ? ('ai' as const) : null,
      needsReview: !sure,
    }
  })
}
