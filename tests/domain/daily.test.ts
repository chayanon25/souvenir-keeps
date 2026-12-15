import { describe, expect, it } from 'vitest'
import { dailyTable, type DayInput } from '@/domain/daily'

const wage = () => 400

describe('dailyTable', () => {
  it('builds rows for open days only, sorted, with negative margins', () => {
    const days: DayInput[] = [
      { date: '2026-11-03', status: 'confirmed', sales: 0 },
      { date: '2026-11-01', status: 'confirmed', sales: 3040 },
      { date: '2026-11-04', status: 'closed', sales: 0 },
      { date: '2026-11-02', status: 'confirmed', sales: 350 },
    ]
    const t = dailyTable(days, wage)
    expect(t.rows.map((r) => r.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03'])
    expect(t.rows.map((r) => r.margin)).toEqual([2640, -50, -400])
    expect(t.rows.map((r) => r.negative)).toEqual([false, true, true])
    expect(t.openDays).toBe(3)
    expect(t.totalSales).toBe(3390)
    expect(t.totalWages).toBe(1200)
    expect(t.negativeDays).toBe(2)
    expect(t.negativeSum).toBe(-450)
  })

  it('returns zeros for no days', () => {
    expect(dailyTable([], wage)).toEqual({ rows: [], openDays: 0, totalSales: 0, totalWages: 0, negativeDays: 0, negativeSum: 0 })
  })
})
