export const CONFIDENCE_THRESHOLD = 0.8

export interface ReviewLine {
  productId: string | null
  qty: number
  unitPrice: number
  confidence: number
  candidateCount: number
}

export type Resolution = 'auto' | 'ask'

/** The AI may assign a code on its own only when it found exactly one product and is at least 80% sure. */
export function resolutionFor(line: ReviewLine): Resolution {
  return line.productId !== null && line.confidence >= CONFIDENCE_THRESHOLD && line.candidateCount <= 1 ? 'auto' : 'ask'
}

export function lineTotal(line: ReviewLine): number {
  return line.qty * line.unitPrice
}

/** Sum of lines minus the total written in the notebook; null when no total was written. */
export function totalsDifference(lines: ReviewLine[], writtenTotal: number | null): number | null {
  if (writtenTotal === null) return null
  return lines.reduce((s, l) => s + lineTotal(l), 0) - writtenTotal
}

/** A day can be confirmed when every line has a product. No lines means nothing was sold, which a written total above 0 contradicts. */
export function canConfirmDay(lines: ReviewLine[], writtenTotal: number | null = null): boolean {
  if (lines.length === 0 && writtenTotal !== null && writtenTotal > 0) return false
  return lines.every((l) => l.productId !== null)
}
