export type PaymentMethod = 'cash' | 'transfer' | 'card'

const MARKS: Record<string, PaymentMethod> = { 'ส': 'cash', 'อ': 'transfer', 'บ': 'card' }

/** Notebook mark next to a sale: ส cash, อ transfer, บ card. Blank or unknown counts as cash. */
export function paymentFromMark(mark: string | null | undefined): PaymentMethod {
  return MARKS[(mark ?? '').trim()] ?? 'cash'
}
