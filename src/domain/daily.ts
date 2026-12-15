export interface DayInput {
  date: string
  status: 'confirmed' | 'closed'
  sales: number
}

export interface DayRow {
  date: string
  sales: number
  wage: number
  margin: number
  negative: boolean
}

export interface DailyTable {
  rows: DayRow[]
  openDays: number
  totalSales: number
  totalWages: number
  negativeDays: number
  negativeSum: number
}

/** Open days only; a day missing from the input or marked closed means the shop was closed and no wage is paid. */
export function dailyTable(days: DayInput[], wageFor: (date: string) => number): DailyTable {
  const rows = days
    .filter((d) => d.status === 'confirmed')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const wage = wageFor(d.date)
      const margin = d.sales - wage
      return { date: d.date, sales: d.sales, wage, margin, negative: margin < 0 }
    })
  const negatives = rows.filter((r) => r.negative)
  return {
    rows,
    openDays: rows.length,
    totalSales: rows.reduce((s, r) => s + r.sales, 0),
    totalWages: rows.reduce((s, r) => s + r.wage, 0),
    negativeDays: negatives.length,
    negativeSum: negatives.reduce((s, r) => s + r.margin, 0),
  }
}
