import { describe, expect, it } from 'vitest'
import { clashes, type RateSetting } from '@/domain/rates'

const r = (kind: RateSetting['kind'], from: string, months: number[] | null): RateSetting => ({ kind, amount: 1, effectiveFromMonth: from, months })

describe('rate clashes', () => {
  it('clashes when same kind and start month cover a shared month', () => {
    expect(clashes(r('rent', '2027-01', [1, 2]), [r('rent', '2027-01', [2, 3])])).toBe(true)
    expect(clashes(r('rent', '2027-01', null), [r('rent', '2027-01', [5])])).toBe(true)
  })
  it('does not clash across kinds, start months, or separate months', () => {
    expect(clashes(r('rent', '2027-01', [1]), [r('daily_wage', '2027-01', [1])])).toBe(false)
    expect(clashes(r('rent', '2027-01', [1]), [r('rent', '2027-02', [1])])).toBe(false)
    expect(clashes(r('rent', '2027-01', [1, 2]), [r('rent', '2027-01', [3, 4])])).toBe(false)
  })
})
