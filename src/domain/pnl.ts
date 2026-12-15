import { dailyTable, type DailyTable, type DayInput } from './daily'
import { rateFor, type RateSetting } from './rates'

export interface MonthInput {
  month: string
  days: DayInput[]
  purchases: number
  otherExpenses: number
  cardSales: number
  settings: RateSetting[]
}

export interface MonthPnl {
  month: string
  sales: number
  wages: number
  rent: number
  purchases: number
  otherExpenses: number
  cardFees: number
  /** Profit before stock purchases, shown beside profit because a big restock month looks worse than it is. */
  beforePurchases: number
  profit: number
  daily: DailyTable
}

export function monthlyPnl(input: MonthInput): MonthPnl {
  const { month, settings } = input
  const wage = rateFor(settings, 'daily_wage', month)
  const daily = dailyTable(input.days, () => wage)
  const rent = rateFor(settings, 'rent', month)
  const cardFees = Math.round((input.cardSales * rateFor(settings, 'card_fee_pct', month)) / 100)
  const beforePurchases = daily.totalSales - daily.totalWages - rent - input.otherExpenses - cardFees
  return {
    month,
    sales: daily.totalSales,
    wages: daily.totalWages,
    rent,
    purchases: input.purchases,
    otherExpenses: input.otherExpenses,
    cardFees,
    beforePurchases,
    profit: beforePurchases - input.purchases,
    daily,
  }
}
