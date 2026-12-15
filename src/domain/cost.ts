/** Weighted average unit cost in whole baht; null when nothing has been bought yet. */
export function weightedAverageCost(entries: { qty: number; unitCost: number }[]): number | null {
  const qty = entries.reduce((s, e) => s + e.qty, 0)
  if (qty <= 0) return null
  return Math.round(entries.reduce((s, e) => s + e.qty * e.unitCost, 0) / qty)
}

/** Cost per piece of something made in-house: material spend divided by pieces made. */
export function selfMadeUnitCost(materialSpend: number, qtyMade: number): number {
  if (qtyMade <= 0) throw new Error('qtyMade must be positive')
  return Math.round(materialSpend / qtyMade)
}
