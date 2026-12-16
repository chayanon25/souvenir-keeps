import type { MonthPnl } from '@/domain/pnl'
import type { Db } from './db/client'
import { and, eq, isNull } from 'drizzle-orm'
import { auditLog, monthClosings } from './db/schema'

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  BACKUPS: R2Bucket
  /** https://<team>.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  /** Worker secrets (wrangler secret put); the webhook answers 503 until both are set */
  LINE_CHANNEL_SECRET?: string
  LINE_CHANNEL_TOKEN?: string
  /** Worker secret; without it photos are kept and the day waits as "received" until the key is set */
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
  /** Local dev and tests only (.dev.vars); never set in production */
  DEV_NO_AUTH?: string
}

export type AppEnv = { Bindings: Env; Variables: { email: string } }

export const isDate = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d)
// Whole baht, capped so a typo of extra zeros is refused
export const isBaht = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10_000_000
export const isId = (s: string) => /^\d+$/.test(s)
export const body = async (c: { req: { json: () => Promise<unknown> } }) => ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>

export const isMoney = (n: unknown) => n === null || isBaht(n)

/** One row per change, so the owner can see what was edited after the fact. */
export async function audit(db: Db, by: string, tableName: string, rowId: string | number, action: 'insert' | 'update' | 'delete' | 'confirm' | 'reopen', before: unknown, after: unknown) {
  await db.insert(auditLog).values({ tableName, rowId: String(rowId), action, before: before ?? null, after: after ?? null, by, at: Date.now() })
}


/** A closed month is locked: nothing that changes its figures may be written until the owner reopens it with a reason. */
export async function monthClosed(db: Db, month: string): Promise<boolean> {
  return (await closedSnapshot(db, month)) !== null
}

/** The P&L saved when the month was closed, or null while it is open. Closed months show this, so later rate edits cannot change them. */
export async function closedSnapshot(db: Db, month: string): Promise<MonthPnl | null> {
  const [row] = await db.select({ snapshot: monthClosings.snapshot }).from(monthClosings).where(and(eq(monthClosings.month, month), isNull(monthClosings.reopenedAt)))
  return row ? (row.snapshot as unknown as MonthPnl) : null
}

export const CLOSED_ERROR = 'เดือนนี้ปิดแล้ว ต้องเปิดเดือนก่อนแก้'
