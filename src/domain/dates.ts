const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_STARTS_AT_MS = 6 * 60 * 60 * 1000

/** Business date (YYYY-MM-DD) of a message: Thai time, and anything before 06:00 counts as the previous day. */
export function businessDateFromReceived(receivedAt: Date): string {
  const shifted = new Date(receivedAt.getTime() + BANGKOK_OFFSET_MS - DAY_STARTS_AT_MS)
  return shifted.toISOString().slice(0, 10)
}

export function monthOf(date: string): string {
  return date.slice(0, 7)
}

export function monthNumber(month: string): number {
  return Number(month.slice(5, 7))
}

export function daysInMonth(month: string): string[] {
  const year = Number(month.slice(0, 4))
  const count = new Date(Date.UTC(year, monthNumber(month), 0)).getUTCDate()
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

/** Days of the month up to today with no sales entered: either the shop was closed or nobody has typed them in yet. */
export function missingDays(month: string, entered: string[], today: string): string[] {
  const have = new Set(entered)
  return daysInMonth(month).filter((d) => d <= today && !have.has(d))
}
