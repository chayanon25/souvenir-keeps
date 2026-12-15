import { describe, expect, it } from 'vitest'
import { missingDays } from '@/domain/dates'

describe('missingDays', () => {
  it('lists days up to today that have no sales entered', () => {
    expect(missingDays('2026-12', ['2026-12-01', '2026-12-03'], '2026-12-04')).toEqual(['2026-12-02', '2026-12-04'])
  })
  it('covers the whole month once it is over, and nothing for a future month', () => {
    expect(missingDays('2026-11', [], '2026-12-04')).toHaveLength(30)
    expect(missingDays('2027-01', [], '2026-12-04')).toEqual([])
  })
})
