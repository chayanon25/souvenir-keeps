import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from './db/client'
import { dailyReports, staff } from './db/schema'
import type { LineApi } from './line'

/** Copies every table to R2 as one JSON file, on top of D1's own 30-day Time Travel. Returns the key written. */
export async function backup(d1: D1Database, bucket: R2Bucket, now: Date): Promise<string> {
  const { results: tables } = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>()
  const dump: Record<string, unknown[]> = {}
  for (const { name } of tables) dump[name] = (await d1.prepare(`SELECT * FROM "${name}"`).all()).results
  const key = `backups/${now.toISOString().slice(0, 10)}.json`
  await bucket.put(key, JSON.stringify(dump), { httpMetadata: { contentType: 'application/json' } })
  return key
}

/** One morning LINE message to the owner(s) when days wait for review. Returns the text sent, or null when nothing waits. */
export async function notifyOwner(db: Db, line: LineApi): Promise<string | null> {
  const waiting = await db
    .select({ date: dailyReports.businessDate, status: dailyReports.status })
    .from(dailyReports)
    .where(inArray(dailyReports.status, ['received', 'parse_failed', 'pending_review']))
    .orderBy(dailyReports.businessDate)
  if (waiting.length === 0) return null
  const ready = waiting.filter((d) => d.status === 'pending_review').map((d) => d.date)
  const unread = waiting.filter((d) => d.status !== 'pending_review').map((d) => d.date)
  const text = [
    ready.length ? `รอตรวจในเว็บ ${ready.length} วัน: ${ready.join(', ')}` : '',
    unread.length ? `ยังไม่ได้อ่านรูป ${unread.length} วัน: ${unread.join(', ')} (เปิด Mac แล้วพิมพ์ "อ่านยอดที่รอ")` : '',
  ]
    .filter(Boolean)
    .join('\n')
  const owners = await db.select({ id: staff.lineUserId }).from(staff).where(and(eq(staff.role, 'owner'), eq(staff.active, true)))
  for (const o of owners) await line.push(o.id, text)
  return text
}
