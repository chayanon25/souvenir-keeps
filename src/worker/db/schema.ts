import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

// Money = integer baht. Dates = text YYYY-MM-DD (Asia/Bangkok business date). Months = text YYYY-MM.
// Timestamps = integer epoch ms. Lists = text JSON. Choices = text enums.

const id = () => integer('id').primaryKey({ autoIncrement: true })
const createdAt = () => integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
const jsonList = <T>(name: string) => text(name, { mode: 'json' }).$type<T[]>().notNull().default(sql`'[]'`)

export const categories = sqliteTable('categories', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
})

export const suppliers = sqliteTable('suppliers', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: ['wholesale', 'self_made'] }).notNull(),
  hasBill: integer('has_bill', { mode: 'boolean' }).notNull().default(true),
  note: text('note'),
})

export const products = sqliteTable('products', {
  id: id(),
  code: text('code').notNull().unique(),
  category: text('category').notNull().references(() => categories.code),
  name: text('name').notNull(),
  nameEn: text('name_en'),
  aliases: jsonList<string>('aliases'),
  price: integer('price'),
  unitCost: integer('unit_cost'),
  costStatus: text('cost_status', { enum: ['confirmed', 'estimated', 'unknown'] }).notNull().default('unknown'),
  supplier: text('supplier').references(() => suppliers.code),
  oldCodes: text('old_codes'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sampleImageIds: jsonList<number>('sample_image_ids'),
  completeness: text('completeness', { enum: ['minimal', 'partial', 'complete'] }).notNull().default('minimal'),
  note: text('note'),
  createdAt: createdAt(),
})

export const selfMadeCosts = sqliteTable('self_made_costs', {
  id: id(),
  date: text('date').notNull(),
  maker: text('maker').notNull().references(() => suppliers.code),
  product: integer('product').notNull().references(() => products.id),
  materialSpend: integer('material_spend').notNull(),
  qtyMade: integer('qty_made').notNull(),
  unitCost: integer('unit_cost').notNull(),
})

export const staff = sqliteTable('staff', {
  id: id(),
  lineUserId: text('line_user_id').notNull().unique(),
  name: text('name').notNull(),
  role: text('role', { enum: ['staff', 'owner'] }).notNull().default('staff'),
  active: integer('active', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
})

export const dailyReports = sqliteTable('daily_reports', {
  id: id(),
  businessDate: text('business_date').notNull().unique(),
  status: text('status', { enum: ['received', 'parsed', 'parse_failed', 'pending_review', 'confirmed', 'closed'] })
    .notNull()
    .default('received'),
  closedFlag: integer('closed_flag', { mode: 'boolean' }).notNull().default(false),
  writtenTotal: integer('written_total'),
  writtenWage: integer('written_wage'),
  writtenNet: integer('written_net'),
  parseAttempts: integer('parse_attempts').notNull().default(0),
  confirmedAt: integer('confirmed_at'),
  confirmedBy: text('confirmed_by'),
  createdAt: createdAt(),
})

export const purchaseBills = sqliteTable('purchase_bills', {
  id: id(),
  billDate: text('bill_date').notNull(),
  paidMonth: text('paid_month').notNull(),
  vendor: text('vendor').notNull(),
  total: integer('total').notNull(),
  hasReceipt: integer('has_receipt', { mode: 'boolean' }).notNull().default(true),
  imageIds: jsonList<number>('image_ids'),
  status: text('status', { enum: ['draft', 'confirmed'] }).notNull().default('draft'),
  note: text('note'),
  createdAt: createdAt(),
})

/** Items on a purchase bill, read by Claude; lines with a product count as stock received once the bill is confirmed. */
export const billLines = sqliteTable(
  'bill_lines',
  {
    id: id(),
    bill: integer('bill').notNull().references(() => purchaseBills.id),
    product: integer('product').references(() => products.id),
    rawText: text('raw_text').notNull(),
    qty: integer('qty').notNull(),
    unitCost: integer('unit_cost').notNull(),
  },
  (t) => [index('bill_lines_bill_idx').on(t.bill)],
)

export const images = sqliteTable('images', {
  id: id(),
  source: text('source', { enum: ['line', 'bill_upload', 'product_upload'] }).notNull(),
  storagePath: text('storage_path').notNull(),
  sha256: text('sha256').notNull().unique(),
  width: integer('width'),
  height: integer('height'),
  bytes: integer('bytes'),
  receivedAt: integer('taken_or_received_at').notNull(),
  uploadedBy: text('uploaded_by'),
  reportId: integer('report_id').references(() => dailyReports.id),
  billId: integer('bill_id').references(() => purchaseBills.id),
  productId: integer('product_id').references(() => products.id),
  aiLabel: text('ai_label'),
})

export const reportMessages = sqliteTable('report_messages', {
  id: id(),
  report: integer('report').notNull().references(() => dailyReports.id),
  lineMessageId: text('line_message_id').notNull().unique(),
  /** LINE user id of whoever sent it; messages from people not yet approved are kept but not read */
  sender: text('sender'),
  type: text('type', { enum: ['text', 'image'] }).notNull(),
  text: text('text'),
  imageId: integer('image_id').references(() => images.id),
  receivedAt: integer('received_at').notNull(),
})

export type Candidate = { productId: number; confidence: number }

export const saleLines = sqliteTable(
  'sale_lines',
  {
    id: id(),
    report: integer('report').notNull().references(() => dailyReports.id),
    product: integer('product').references(() => products.id),
    rawText: text('raw_text').notNull(),
    /** Thai meaning of what staff wrote (they write in Burmese), from the AI */
    rawTextTh: text('raw_text_th'),
    qty: integer('qty').notNull(),
    unitPrice: integer('unit_price').notNull(),
    lineTotal: integer('line_total').notNull(),
    paymentMethod: text('payment_method', { enum: ['cash', 'transfer', 'card'] }).notNull().default('cash'),
    confidence: integer('confidence_pct').notNull().default(0),
    candidates: jsonList<Candidate>('candidates'),
    resolvedBy: text('resolved_by', { enum: ['ai', 'staff', 'owner'] }),
    needsReview: integer('needs_review', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('sale_lines_report_idx').on(t.report)],
)

export const clarifications = sqliteTable('clarifications', {
  id: id(),
  saleLine: integer('sale_line').notNull().references(() => saleLines.id),
  askedAt: integer('asked_at').notNull(),
  imageId: integer('image_id').references(() => images.id),
  options: jsonList<number>('options'),
  answeredAt: integer('answered_at'),
  answer: text('answer'),
  escalatedAt: integer('escalated_at'),
})

export const wageEntries = sqliteTable('wage_entries', {
  id: id(),
  businessDate: text('business_date').notNull().unique(),
  amount: integer('amount').notNull(),
  source: text('source', { enum: ['deducted_from_drawer'] }).notNull().default('deducted_from_drawer'),
})

export const purchaseLines = sqliteTable(
  'purchase_lines',
  {
    id: id(),
    bill: integer('bill').notNull().references(() => purchaseBills.id),
    lineNo: integer('line_no').notNull(),
    product: integer('product').references(() => products.id),
    textOnBill: text('text_on_bill'),
    qtyUnits: integer('qty_units').notNull(),
    unitsPerPack: integer('units_per_pack').notNull().default(1),
    unitCost: integer('unit_cost'),
    amount: integer('amount').notNull(),
  },
  (t) => [uniqueIndex('purchase_lines_bill_line_idx').on(t.bill, t.lineNo)],
)

export const expenses = sqliteTable('expenses', {
  id: id(),
  month: text('month').notNull(),
  date: text('date'),
  category: text('category', { enum: ['rent', 'other'] }).notNull(),
  /** What an 'other' expense was for (ไฟ, น้ำ, ถุง...); free text so new tags need no migration */
  tag: text('tag'),
  amount: integer('amount').notNull(),
  note: text('note'),
})

export const rateSettings = sqliteTable(
  'rate_settings',
  {
    id: id(),
    kind: text('kind', { enum: ['rent', 'daily_wage', 'card_fee_pct'] }).notNull(),
    amount: integer('amount').notNull(),
    effectiveFromMonth: text('effective_from_month').notNull(),
    months: text('months', { mode: 'json' }).$type<number[] | null>(),
  },
  (t) => [uniqueIndex('rate_settings_kind_from_months_idx').on(t.kind, t.effectiveFromMonth, t.months)],
)

export const stockMovements = sqliteTable(
  'stock_movements',
  {
    id: id(),
    product: integer('product').notNull().references(() => products.id),
    date: text('date').notNull(),
    qty: integer('qty').notNull(),
    reason: text('reason', { enum: ['purchase', 'sale', 'count_adjust'] }).notNull(),
    ref: text('ref'),
  },
  (t) => [index('stock_movements_product_idx').on(t.product, t.date)],
)

export const stockCounts = sqliteTable('stock_counts', {
  id: id(),
  product: integer('product').notNull().references(() => products.id),
  countedAt: integer('counted_at').notNull(),
  qty: integer('qty').notNull(),
  isInitial: integer('is_initial', { mode: 'boolean' }).notNull().default(false),
})

export const monthClosings = sqliteTable('month_closings', {
  id: id(),
  month: text('month').notNull().unique(),
  closedAt: integer('closed_at').notNull(),
  reopenedAt: integer('reopened_at'),
  reopenReason: text('reopen_reason'),
  snapshot: text('snapshot', { mode: 'json' }).$type<Record<string, unknown>>(),
})

export const auditLog = sqliteTable('audit_log', {
  id: id(),
  tableName: text('table_name').notNull(),
  rowId: text('row_id').notNull(),
  action: text('action', { enum: ['insert', 'update', 'delete', 'confirm', 'reopen'] }).notNull(),
  before: text('before', { mode: 'json' }),
  after: text('after', { mode: 'json' }),
  by: text('by').notNull(),
  at: integer('at').notNull(),
})
