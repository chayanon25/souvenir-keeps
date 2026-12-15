import { describe, expect, it } from 'vitest'
import { businessDateFromReceived, daysInMonth, monthNumber, monthOf } from '@/domain/dates'

describe('businessDateFromReceived', () => {
  it('uses Thai time and a 06:00 day boundary', () => {
    expect(businessDateFromReceived(new Date('2026-12-15T14:30:00Z'))).toBe('2026-12-15') // 21:30
    expect(businessDateFromReceived(new Date('2026-12-15T17:30:00Z'))).toBe('2026-12-15') // 00:30 next day
    expect(businessDateFromReceived(new Date('2026-12-15T22:59:00Z'))).toBe('2026-12-15') // 05:59
    expect(businessDateFromReceived(new Date('2026-12-15T23:00:00Z'))).toBe('2026-12-16') // 06:00
    expect(businessDateFromReceived(new Date('2026-12-31T18:00:00Z'))).toBe('2026-12-31') // 01:00 on 1 Jan
  })
})

describe('month helpers', () => {
  it('derives month, month number and days', () => {
    expect(monthOf('2026-11-30')).toBe('2026-11')
    expect(monthNumber('2027-02')).toBe(2)
    expect(daysInMonth('2026-11')).toHaveLength(30)
    expect(daysInMonth('2028-02')).toHaveLength(29)
    expect(daysInMonth('2026-11')[0]).toBe('2026-11-01')
  })
})
