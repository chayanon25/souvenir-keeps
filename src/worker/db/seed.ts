import { and, eq, inArray, like } from 'drizzle-orm'
import { CATEGORY_CODES } from '../../domain/codes'
import { daysInMonth } from '../../domain/dates'
import type { DayInput } from '../../domain/daily'
import type { MonthInput } from '../../domain/pnl'
import { DEFAULT_RATE_SETTINGS, type RateSetting } from '../../domain/rates'
import type { Db } from './client'
import { categories, dailyReports, expenses, products, purchaseBills, rateSettings, saleLines } from './schema'

export const CATEGORY_NAMES: Record<(typeof CATEGORY_CODES)[number], string> = {
  AN: 'Anklet',
  AS: 'Ashtray',
  BU: 'Bhada',
  BR: 'Bracelet',
  DR: 'Drink',
  EL: 'Elephant',
  FA: 'Fashion',
  FG: 'Figures',
  GN: 'General',
  MG: 'Magnet',
  NE: 'Necklace',
  TY: 'Toys',
  TK: 'Tuk tuk',
  WD: 'Wood',
}

/** Categories and default rates. Safe to run any number of times. */
export async function seedBase(db: Db): Promise<void> {
  await db
    .insert(categories)
    .values(CATEGORY_CODES.map((code) => ({ code, name: CATEGORY_NAMES[code] })))
    .onConflictDoNothing()
  if ((await db.$count(rateSettings)) === 0) {
    await db.insert(rateSettings).values(DEFAULT_RATE_SETTINGS)
  }
}

export const DEMO_MONTH = '2026-11'

const DEMO_PRODUCTS = [
  { code: 'BR-901', category: 'BR', name: 'Demo bead bracelet', price: 100 },
  { code: 'BR-902', category: 'BR', name: 'Demo rope bracelet', price: 50 },
  { code: 'MG-901', category: 'MG', name: 'Demo fridge magnet', price: 100 },
  { code: 'TK-901', category: 'TK', name: 'Demo mini tuk-tuk', price: 150 },
  { code: 'EL-901', category: 'EL', name: 'Demo small elephant', price: 100 },
  { code: 'DR-901', category: 'DR', name: 'Demo can cooler', price: 80 },
  { code: 'BU-901', category: 'BU', name: 'Demo small statue', price: 100 },
  { code: 'FA-901', category: 'FA', name: 'Demo earrings', price: 100 },
  { code: 'WD-901', category: 'WD', name: 'Demo wooden snake', price: 100 },
  { code: 'NE-901', category: 'NE', name: 'Demo shell necklace', price: 120 },
]

/** Clearly fake data for demos and screenshots: 10 products, one month of sales, 2 bills. */
export async function seedDemo(db: Db): Promise<void> {
  await db.insert(products).values(DEMO_PRODUCTS.map((p) => ({ ...p, note: 'demo' }))).onConflictDoNothing()
  const productRows = await db.select().from(products).where(like(products.code, '%-9%'))
  const days = daysInMonth(DEMO_MONTH)

  const existing = await db.select({ d: dailyReports.businessDate }).from(dailyReports).where(inArray(dailyReports.businessDate, days))
  if (existing.length > 0) return

  for (const [i, date] of days.entries()) {
    const closed = i % 10 === 9
    const [report] = await db
      .insert(dailyReports)
      .values({ businessDate: date, status: closed ? 'closed' : 'confirmed', closedFlag: closed, confirmedAt: Date.now(), confirmedBy: 'demo' })
      .returning({ id: dailyReports.id })
    if (closed || !report) continue
    const lineCount = 2 + (i % 4)
    const lines = Array.from({ length: lineCount }, (_, j) => {
      const p = productRows[(i + j * 3) % productRows.length]!
      const qty = 1 + ((i + j) % 3)
      return {
        report: report.id,
        product: p.id,
        rawText: p.name,
        qty,
        unitPrice: p.price ?? 0,
        lineTotal: qty * (p.price ?? 0),
        paymentMethod: j % 4 === 3 ? ('transfer' as const) : ('cash' as const),
        confidence: 100,
        resolvedBy: 'owner' as const,
        needsReview: false,
      }
    })
    await db.insert(saleLines).values(lines)
  }

  await db.insert(purchaseBills).values([
    { billDate: `${DEMO_MONTH}-05`, paidMonth: DEMO_MONTH, vendor: 'Demo wholesale A', total: 3200, status: 'confirmed', note: 'demo' },
    { billDate: `${DEMO_MONTH}-19`, paidMonth: DEMO_MONTH, vendor: 'Demo wholesale B', total: 1850, status: 'confirmed', note: 'demo' },
  ])
}

/** Everything monthlyPnl needs for one month, read from D1. Only confirmed and closed days count. */
export async function loadMonthInput(db: Db, month: string): Promise<MonthInput> {
  const reports = await db
    .select()
    .from(dailyReports)
    .where(and(like(dailyReports.businessDate, `${month}-%`), inArray(dailyReports.status, ['confirmed', 'closed'])))
  const lines = reports.length
    ? await db.select().from(saleLines).where(inArray(saleLines.report, reports.map((r) => r.id)))
    : []
  const days: DayInput[] = reports.map((r) => ({
    date: r.businessDate,
    status: r.status === 'closed' ? 'closed' : 'confirmed',
    sales: lines.filter((l) => l.report === r.id).reduce((s, l) => s + l.lineTotal, 0),
  }))
  const bills = await db.select().from(purchaseBills).where(and(eq(purchaseBills.paidMonth, month), eq(purchaseBills.status, 'confirmed'))) // photo drafts wait for the owner
  const other = await db.select().from(expenses).where(and(eq(expenses.month, month), eq(expenses.category, 'other')))
  const rates = await db.select().from(rateSettings)
  const settings: RateSetting[] = rates.map((r) => ({ kind: r.kind, amount: r.amount, effectiveFromMonth: r.effectiveFromMonth, months: r.months ?? null }))
  return {
    month,
    days,
    purchases: bills.reduce((s, b) => s + b.total, 0),
    otherExpenses: other.reduce((s, e) => s + e.amount, 0),
    cardSales: lines.filter((l) => l.paymentMethod === 'card').reduce((s, l) => s + l.lineTotal, 0),
    settings,
  }
}
