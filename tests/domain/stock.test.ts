import { describe, expect, it } from 'vitest'
import { stockOf } from '@/domain/stock'

const ins = [
  { product: 1, date: '2026-12-01', qty: 10 },
  { product: 1, date: '2026-12-05', qty: 5 },
]
const outs = [
  { product: 1, date: '2026-12-02', qty: 3 },
  { product: 1, date: '2026-12-06', qty: 2 },
  { product: 2, date: '2026-11-01', qty: 4 },
]

describe('stockOf', () => {
  it('shows only in and out before the first count, no on-hand figure', () => {
    const [a] = stockOf([1], ins, outs, [], '2026-12-10')
    expect(a).toEqual({ product: 1, received: 15, sold: 5, sold30: 5, lastCount: null, onHand: null })
  })

  it('on hand = last count + received after it - sold after it; count day movements are already in the count', () => {
    const [a] = stockOf([1], ins, outs, [{ product: 1, date: '2026-12-02', qty: 8 }, { product: 1, date: '2026-11-20', qty: 99 }], '2026-12-10')
    expect(a!.lastCount).toEqual({ date: '2026-12-02', qty: 8 })
    expect(a!.onHand).toBe(8 + 5 - 2)
  })

  it('sold30 counts only the last 30 days, and products with nothing still get a row', () => {
    const rows = stockOf([2, 3], ins, outs, [], '2026-12-10')
    expect(rows).toEqual([
      { product: 2, received: 0, sold: 4, sold30: 0, lastCount: null, onHand: null },
      { product: 3, received: 0, sold: 0, sold30: 0, lastCount: null, onHand: null },
    ])
  })
})
