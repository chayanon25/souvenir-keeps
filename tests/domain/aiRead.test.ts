import { describe, expect, it } from 'vitest'
import { parseAiReport, toSaleLines } from '@/domain/aiRead'

const catalog = [
  { id: 1, code: 'BR-001', price: 100 },
  { id: 2, code: 'MG-001', price: 100 },
]

describe('parseAiReport', () => {
  it('accepts a well-formed reply and clamps confidence into 0-1', () => {
    const r = parseAiReport({
      business_date: '2026-12-15', written_total: 300, written_wage: 400, written_net: null,
      lines: [{ raw_text: 'กำไล', qty: 2, unit_price: 100, payment_method: 'cash', product_code: 'BR-001', confidence: 1.4, candidates: [] }],
    })
    expect(r.lines[0]!.confidence).toBe(1)
    expect(r.writtenTotal).toBe(300)
  })
  it('refuses a reply with missing or nonsense fields instead of guessing', () => {
    expect(() => parseAiReport({ lines: [{ raw_text: 'x', qty: -1, unit_price: 100 }] })).toThrow()
    expect(() => parseAiReport({ lines: 'nope' })).toThrow()
    expect(() => parseAiReport({ business_date: '2026-13-01', lines: [] })).toThrow()
  })
  it('treats an unknown payment method as cash and an unreadable date as null', () => {
    const r = parseAiReport({ business_date: null, lines: [{ raw_text: 'x', qty: 1, unit_price: 50, payment_method: '?', product_code: null, confidence: 0.5 }] })
    expect(r.lines[0]!.paymentMethod).toBe('cash')
    expect(r.businessDate).toBeNull()
  })
})

describe('toSaleLines', () => {
  const read = (code: string | null, confidence: number, candidates: string[] = []) =>
    parseAiReport({ lines: [{ raw_text: 'กำไล', qty: 2, unit_price: 90, payment_method: 'transfer', product_code: code, confidence, candidates }] })

  it('lets the AI set the code itself only when it is sure (0.8 or more) and the code exists', () => {
    const [l] = toSaleLines(read('BR-001', 0.85), catalog)
    expect(l).toMatchObject({ product: 1, resolvedBy: 'ai', needsReview: false, lineTotal: 180, confidence: 85, paymentMethod: 'transfer' })
  })
  it('sends unsure, unknown or missing codes to review with up to 3 candidates', () => {
    expect(toSaleLines(read('BR-001', 0.79), catalog)[0]).toMatchObject({ product: null, needsReview: true, resolvedBy: null })
    expect(toSaleLines(read('ZZ-999', 0.99), catalog)[0]).toMatchObject({ product: null, needsReview: true })
    expect(toSaleLines(read('BR-001', 0.95, ['MG-001']), catalog)[0]).toMatchObject({ product: null, needsReview: true })
    const [l] = toSaleLines(read(null, 0.3, ['MG-001', 'BR-001', 'XX-1', 'BR-001']), catalog)
    expect(l!.candidates.map((c) => c.productId)).toEqual([2, 1])
  })
})
