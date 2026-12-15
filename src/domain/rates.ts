import { monthNumber } from './dates'

export type RateKind = 'rent' | 'daily_wage' | 'card_fee_pct'

export interface RateSetting {
  kind: RateKind
  amount: number
  /** YYYY-MM: first month this setting applies to */
  effectiveFromMonth: string
  /** Month numbers 1-12 this setting covers; null = every month */
  months: number[] | null
}

export const DEFAULT_RATE_SETTINGS: RateSetting[] = [
  { kind: 'rent', amount: 10000, effectiveFromMonth: '2026-09', months: [3, 4, 5, 6, 7, 8, 9, 10] },
  { kind: 'rent', amount: 15000, effectiveFromMonth: '2026-09', months: [11, 12, 1, 2] },
  { kind: 'daily_wage', amount: 400, effectiveFromMonth: '2026-09', months: null },
  { kind: 'card_fee_pct', amount: 0, effectiveFromMonth: '2026-09', months: null },
]

export function rateFor(settings: RateSetting[], kind: RateKind, month: string): number {
  const m = monthNumber(month)
  const candidates = settings.filter(
    (s) => s.kind === kind && s.effectiveFromMonth <= month && (s.months === null || s.months.includes(m)),
  )
  if (candidates.length === 0) throw new Error(`No ${kind} rate for ${month}`)
  const latest = candidates.reduce((a, b) => (b.effectiveFromMonth > a.effectiveFromMonth ? b : a))
  if (candidates.filter((c) => c.effectiveFromMonth === latest.effectiveFromMonth).length > 1) {
    throw new Error(`Two ${kind} settings start ${latest.effectiveFromMonth} and both cover ${month}`)
  }
  return latest.amount
}

/** True when a new setting would make rateFor ambiguous: same kind and start month, and at least one month covered by both. */
export function clashes(next: RateSetting, existing: RateSetting[]): boolean {
  return existing.some(
    (s) =>
      s.kind === next.kind &&
      s.effectiveFromMonth === next.effectiveFromMonth &&
      (s.months === null || next.months === null || s.months.some((m) => next.months!.includes(m))),
  )
}
