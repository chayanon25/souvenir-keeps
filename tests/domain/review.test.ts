import { describe, expect, it } from 'vitest'
import { canConfirmDay, CONFIDENCE_THRESHOLD, lineTotal, resolutionFor, totalsDifference, type ReviewLine } from '@/domain/review'

const line = (p: Partial<ReviewLine> = {}): ReviewLine => ({ productId: 'p1', qty: 1, unitPrice: 100, confidence: 0.9, candidateCount: 1, ...p })

describe('review rules', () => {
  it('auto-assigns only when sure', () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.8)
    expect(resolutionFor(line({ confidence: 0.8 }))).toBe('auto')
    expect(resolutionFor(line({ confidence: 0.79 }))).toBe('ask')
    expect(resolutionFor(line({ confidence: 0.95, candidateCount: 2 }))).toBe('ask')
    expect(resolutionFor(line({ productId: null }))).toBe('ask')
  })
  it('compares totals with the written total', () => {
    expect(lineTotal(line({ qty: 3, unitPrice: 100 }))).toBe(300)
    expect(totalsDifference([line({ qty: 3, unitPrice: 100 }), line({ qty: 1, unitPrice: 120 })], 400)).toBe(20)
    expect(totalsDifference([line()], null)).toBeNull()
  })
  it('confirms only when every line has a product', () => {
    expect(canConfirmDay([line(), line({ productId: null })])).toBe(false)
    expect(canConfirmDay([])).toBe(true)
    expect(canConfirmDay([], 1200)).toBe(false)
    expect(canConfirmDay([], 0)).toBe(true)
  })
})
