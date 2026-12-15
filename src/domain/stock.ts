/** + received, - sold or adjusted */
export type StockMove = { qty: number }

/** Stock is unknown until the first count; after that it is the count plus every move since. */
export function stockOnHand(initialCount: number | null, movesSinceCount: StockMove[]): number | null {
  if (initialCount === null) return null
  return movesSinceCount.reduce((s, m) => s + m.qty, initialCount)
}
