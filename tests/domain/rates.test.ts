import { describe, expect, it } from 'vitest'
import { DEFAULT_RATE_SETTINGS as D, rateFor, type RateSetting } from '@/domain/rates'

describe('rateFor', () => {
  it('uses the season ranges for rent', () => {
    expect(rateFor(D, 'rent', '2026-09')).toBe(10000)
    expect(rateFor(D, 'rent', '2026-10')).toBe(10000)
    expect(rateFor(D, 'rent', '2026-11')).toBe(15000)
    expect(rateFor(D, 'rent', '2027-02')).toBe(15000)
    expect(rateFor(D, 'rent', '2027-03')).toBe(10000)
  })

  it('has wage and card fee defaults', () => {
    expect(rateFor(D, 'daily_wage', '2026-12')).toBe(400)
    expect(rateFor(D, 'card_fee_pct', '2026-12')).toBe(0)
  })

  it('applies a new rate only from its effective month', () => {
    const S: RateSetting[] = [...D, { kind: 'rent', amount: 18000, effectiveFromMonth: '2027-11', months: [11, 12, 1, 2] }]
    expect(rateFor(S, 'rent', '2026-11')).toBe(15000)
    expect(rateFor(S, 'rent', '2027-11')).toBe(18000)
    expect(rateFor(S, 'rent', '2028-03')).toBe(10000)
  })

  it('refuses two settings for the same month and start date', () => {
    const S: RateSetting[] = [...D, { kind: 'rent', amount: 12000, effectiveFromMonth: '2026-09', months: null }]
    expect(() => rateFor(S, 'rent', '2026-11')).toThrow()
  })

  it('throws when no rate applies', () => {
    expect(() => rateFor([], 'rent', '2026-11')).toThrow()
    expect(() => rateFor(D, 'rent', '2026-08')).toThrow()
  })
})
