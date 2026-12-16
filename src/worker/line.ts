import { and, desc, eq, ne } from 'drizzle-orm'
import { businessDateFromReceived } from '../domain/dates'
import type { Db } from './db/client'
import { dailyReports, images, reportMessages, staff } from './db/schema'

/** The few LINE Messaging API calls this app makes; tests pass a fake. */
export interface LineApi {
  reply(replyToken: string, text: string): Promise<void>
  push(to: string, text: string): Promise<void>
  content(messageId: string): Promise<{ bytes: ArrayBuffer; contentType: string }>
  profile(userId: string): Promise<{ displayName: string } | null>
}

export type LineEvent = {
  type: string
  replyToken?: string
  timestamp: number
  source: { userId?: string }
  message?: { id: string; type: string; text?: string }
}

export function lineApi(token: string): LineApi {
  const auth = { authorization: `Bearer ${token}` }
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`https://api.line.me/v2/bot/${path}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`LINE ${path} ${r.status}`)
  }
  return {
    reply: (replyToken, text) => post('message/reply', { replyToken, messages: [{ type: 'text', text }] }),
    push: (to, text) => post('message/push', { to, messages: [{ type: 'text', text }] }),
    async content(messageId) {
      const r = await fetch(`https://api-data.line.me/v2/bot/message/${messageId}/content`, { headers: auth })
      if (!r.ok) throw new Error(`LINE content ${r.status}`)
      return { bytes: await r.arrayBuffer(), contentType: r.headers.get('content-type') ?? 'image/jpeg' }
    },
    async profile(userId) {
      const r = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, { headers: auth })
      return r.ok ? ((await r.json()) as { displayName: string }) : null
    },
  }
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function signBody(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
}

/** Constant-time compare of the x-line-signature header against our own HMAC of the raw body. */
export async function verifySignature(secret: string, body: string, signature: string | undefined): Promise<boolean> {
  if (!signature) return false
  const expected = new TextEncoder().encode(await signBody(secret, body))
  const given = new TextEncoder().encode(signature)
  // timingSafeEqual is a Workers extension, missing from the DOM typings
  const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean }
  return expected.length === given.length && subtle.timingSafeEqual(expected, given)
}

const BURST_MS = 60_000
export const REPLY_RECEIVED = 'บันทึกแล้ว รอตรวจในเว็บ'
export const REPLY_PENDING = 'ได้รับแล้ว รอเจ้าของร้านอนุมัติก่อน ข้อความจะถูกเก็บไว้'

async function senderOf(db: Db, line: LineApi, userId: string) {
  const [found] = await db.select().from(staff).where(eq(staff.lineUserId, userId))
  if (found) return found
  const name = (await line.profile(userId).catch(() => null))?.displayName ?? 'ไม่ทราบชื่อ'
  const [created] = await db.insert(staff).values({ lineUserId: userId, name, active: false }).onConflictDoNothing().returning()
  return created ?? (await db.select().from(staff).where(eq(staff.lineUserId, userId)))[0]!
}

async function storeImage(db: Db, bucket: R2Bucket, line: LineApi, messageId: string, at: number, reportId: number, userId: string): Promise<number> {
  const { bytes, contentType } = await line.content(messageId)
  const sha = hex(await crypto.subtle.digest('SHA-256', bytes))
  const day = businessDateFromReceived(new Date(at))
  const ext = contentType.includes('png') ? 'png' : 'jpg'
  const storagePath = `images/${day.slice(0, 4)}/${day.slice(5, 7)}/${sha}.${ext}`
  await bucket.put(storagePath, bytes, { httpMetadata: { contentType } })
  await db.insert(images).values({ source: 'line', storagePath, sha256: sha, bytes: bytes.byteLength, receivedAt: at, uploadedBy: userId, reportId }).onConflictDoNothing()
  return (await db.select({ id: images.id }).from(images).where(eq(images.sha256, sha)))[0]!.id
}

/**
 * Saves every text and photo staff send, filed under the business date it was sent (before 06:00 counts as the day before).
 * Returns the reports that should be read by the AI: only from approved staff, and never a day the owner already confirmed.
 */
export async function handleEvents(deps: { db: Db; images: R2Bucket; line: LineApi }, events: LineEvent[]): Promise<number[]> {
  const { db, line } = deps
  const toRead = new Set<number>()
  for (const ev of events) {
    const userId = ev.source.userId
    if (!userId || (ev.type !== 'message' && ev.type !== 'follow')) continue
    const person = await senderOf(db, line, userId)
    if (ev.type === 'follow') {
      if (ev.replyToken) await line.reply(ev.replyToken, person.active ? 'ส่งรูปสมุดยอดขายมาที่นี่ได้เลย' : REPLY_PENDING).catch(() => {})
      continue
    }
    const m = ev.message!
    if (m.type !== 'text' && m.type !== 'image') continue
    const [seen] = await db.select({ id: reportMessages.id }).from(reportMessages).where(eq(reportMessages.lineMessageId, m.id))
    if (seen) continue // LINE redelivers on timeouts

    const date = businessDateFromReceived(new Date(ev.timestamp))
    await db.insert(dailyReports).values({ businessDate: date }).onConflictDoNothing()
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.businessDate, date))
    const [last] = await db.select({ at: reportMessages.receivedAt }).from(reportMessages).where(eq(reportMessages.sender, userId)).orderBy(desc(reportMessages.receivedAt)).limit(1)

    const imageId = m.type === 'image' ? await storeImage(db, deps.images, line, m.id, ev.timestamp, report!.id, userId) : null
    await db.insert(reportMessages).values({ report: report!.id, lineMessageId: m.id, sender: userId, type: m.type, text: m.text ?? null, imageId, receivedAt: ev.timestamp })

    const locked = report!.status === 'confirmed' || report!.status === 'closed'
    if (person.active && !locked) {
      await db.update(dailyReports).set({ status: 'received' }).where(and(eq(dailyReports.id, report!.id), ne(dailyReports.status, 'received')))
      toRead.add(report!.id)
    }
    // One reply per burst of photos, not one per photo
    if (ev.replyToken && (!last || ev.timestamp - last.at > BURST_MS)) {
      await line.reply(ev.replyToken, !person.active ? REPLY_PENDING : locked ? 'วันนี้เจ้าของยืนยันยอดแล้ว ข้อความเก็บไว้ให้เจ้าของดู' : REPLY_RECEIVED).catch(() => {})
    }
  }
  return [...toRead]
}

