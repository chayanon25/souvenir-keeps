import { describe, expect, it } from 'vitest'
import { monthlyPnl } from '@/domain/pnl'
import { DEFAULT_RATE_SETTINGS, type RateSetting } from '@/domain/rates'
import type { DayInput } from '@/domain/daily'

function novemberDays(): DayInput[] {
  // 28 open days totalling 39,620 and 2 closed days
  const days: DayInput[] = []
  for (let d = 1; d <= 30; d++) {
    const date = `2026-11-${String(d).padStart(2, '0')}`
    if (d > 28) days.push({ date, status: 'closed', sales: 0 })
    else days.push({ date, status: 'confirmed', sales: d === 1 ? 39620 - 27 * 1415 : 1415 })
  }
  return days
}

describe('monthlyPnl', () => {
  it('matches the November 2026 report', () => {
    const p = monthlyPnl({ month: '2026-11', days: novemberDays(), purchases: 4857, otherExpenses: 0, cardSales: 0, settings: DEFAULT_RATE_SETTINGS })
    expect(p.sales).toBe(39620)
    expect(p.wages).toBe(11200)
    expect(p.rent).toBe(15000)
    expect(p.cardFees).toBe(0)
    expect(p.beforePurchases).toBe(13420)
    expect(p.profit).toBe(8563)
    expect(p.daily.openDays).toBe(28)
  })

  it('charges the card fee percentage', () => {
    const settings: RateSetting[] = [...DEFAULT_RATE_SETTINGS, { kind: 'card_fee_pct', amount: 3, effectiveFromMonth: '2026-11', months: null }]
    const p = monthlyPnl({ month: '2026-11', days: [], purchases: 0, otherExpenses: 0, cardSales: 1000, settings })
    expect(p.cardFees).toBe(30)
  })
})
