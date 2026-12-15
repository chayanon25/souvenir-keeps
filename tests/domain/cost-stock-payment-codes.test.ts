import { describe, expect, it } from 'vitest'
import { selfMadeUnitCost, weightedAverageCost } from '@/domain/cost'
import { stockOnHand } from '@/domain/stock'
import { paymentFromMark } from '@/domain/payment'
import { CATEGORY_CODES, isValidCode, nextCode } from '@/domain/codes'

describe('cost', () => {
  it('weighted average rounded to baht', () => {
    expect(weightedAverageCost([{ qty: 12, unitCost: 75 }, { qty: 4, unitCost: 95 }])).toBe(80)
    expect(weightedAverageCost([{ qty: 1, unitCost: 10 }, { qty: 2, unitCost: 11 }])).toBe(11)
    expect(weightedAverageCost([])).toBeNull()
  })
  it('self-made unit cost', () => {
    expect(selfMadeUnitCost(600, 20)).toBe(30)
    expect(() => selfMadeUnitCost(600, 0)).toThrow()
  })
})

describe('stock', () => {
  it('needs a baseline count', () => {
    expect(stockOnHand(null, [{ qty: 10 }])).toBeNull()
    expect(stockOnHand(5, [{ qty: 10 }, { qty: -3 }])).toBe(12)
  })
})

describe('payment', () => {
  it('maps notebook marks', () => {
    expect(paymentFromMark('ส')).toBe('cash')
    expect(paymentFromMark('อ')).toBe('transfer')
    expect(paymentFromMark(' บ ')).toBe('card')
    expect(paymentFromMark(undefined)).toBe('cash')
    expect(paymentFromMark('x')).toBe('cash')
  })
})

describe('codes', () => {
  it('has 14 categories', () => {
    expect(CATEGORY_CODES).toHaveLength(14)
    expect(CATEGORY_CODES).toContain('BR')
  })
  it('validates and generates codes', () => {
    expect(isValidCode('BR-001')).toBe(true)
    expect(isValidCode('BR-01')).toBe(false)
    expect(isValidCode('ZZ-001')).toBe(false)
    expect(nextCode('BR', ['BR-001', 'BR-004', 'MG-002'])).toBe('BR-005')
    expect(nextCode('WD', [])).toBe('WD-001')
    expect(() => nextCode('ZZ', [])).toThrow()
  })
})
