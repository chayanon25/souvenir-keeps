export type Move = { product: number; date: string; qty: number }
export type Count = { product: number; date: string; qty: number }
export type StockRow = { product: number; received: number; sold: number; sold30: number; lastCount: { date: string; qty: number } | null; onHand: number | null }

const daysBefore = (date: string, n: number) => new Date(Date.parse(date) - n * 86400_000).toISOString().slice(0, 10)

/**
 * Stock per product from confirmed bill lines (in), confirmed sale lines (out) and counts.
 * Before the first count there is no on-hand figure (design rule 12). A count is taken at the end of its day.
 */
export function stockOf(products: number[], ins: Move[], outs: Move[], counts: Count[], today: string): StockRow[] {
  const from30 = daysBefore(today, 30)
  return products.map((product) => {
    const mine = (list: Move[]) => list.filter((m) => m.product === product)
    const sum = (list: Move[]) => list.reduce((s, m) => s + m.qty, 0)
    const myIn = mine(ins)
    const myOut = mine(outs)
    const last = counts.filter((c) => c.product === product).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
    const after = (list: Move[]) => (last ? list.filter((m) => m.date > last.date) : [])
    return {
      product,
      received: sum(myIn),
      sold: sum(myOut),
      sold30: sum(myOut.filter((m) => m.date > from30)),
      lastCount: last && { date: last.date, qty: last.qty },
      onHand: last ? last.qty + sum(after(myIn)) - sum(after(myOut)) : null,
    }
  })
}
