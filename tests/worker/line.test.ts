import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { getDb } from '@/worker/db/client'
import { dailyReports, images, reportMessages, staff } from '@/worker/db/schema'
import { handleEvents, signBody, type LineApi, type LineEvent } from '@/worker/line'

function fakeLine() {
  const replies: string[] = []
  const api: LineApi = {
    reply: async (_token, text) => void replies.push(text),
    push: async () => {},
    content: async (id) => ({ bytes: new TextEncoder().encode(`image-${id}`).buffer as ArrayBuffer, contentType: 'image/jpeg' }),
    profile: async () => ({ displayName: 'น้องเอ' }),
  }
  return { api, replies }
}

// 2026-12-15 19:00 Bangkok
const T = Date.UTC(2026, 11, 15, 12, 0)
const msg = (id: string, user: string, at: number, message: LineEvent['message']): LineEvent => ({ type: 'message', replyToken: `r${id}`, timestamp: at, source: { userId: user }, message })

describe('LINE webhook events', () => {
  it('registers an unknown sender as pending, keeps the message, and does not read it', async () => {
    const db = getDb(env.DB)
    const { api, replies } = fakeLine()
    const toRead = await handleEvents({ db, images: env.IMAGES, line: api }, [msg('1', 'U-new', T, { id: 'm1', type: 'text', text: 'ยอดวันนี้' })])
    expect(toRead).toEqual([])
    const [s] = await db.select().from(staff).where(eq(staff.lineUserId, 'U-new'))
    expect(s).toMatchObject({ name: 'น้องเอ', active: false })
    const [m] = await db.select().from(reportMessages).where(eq(reportMessages.lineMessageId, 'm1'))
    expect(m).toMatchObject({ type: 'text', text: 'ยอดวันนี้', sender: 'U-new' })
    expect(replies[0]).toContain('รอเจ้าของร้านอนุมัติ')
  })

  it('stores approved staff photos in R2 once, files them under the business date, and replies once per burst', async () => {
    const db = getDb(env.DB)
    await db.insert(staff).values({ lineUserId: 'U-staff', name: 'พนักงาน', active: true })
    const { api, replies } = fakeLine()
    const early = Date.UTC(2026, 11, 15, 22, 30) // 05:30 on the 16th in Bangkok: still the 15th's business day
    const toRead = await handleEvents({ db, images: env.IMAGES, line: api }, [
      msg('2', 'U-staff', early, { id: 'p1', type: 'image' }),
      msg('3', 'U-staff', early + 5_000, { id: 'p2', type: 'image' }),
      msg('4', 'U-staff', early + 6_000, { id: 'p1', type: 'image' }), // LINE redelivery of the same message
    ])
    const [report] = await db.select().from(dailyReports).where(eq(dailyReports.businessDate, '2026-12-15'))
    expect(report?.status).toBe('received')
    expect(toRead).toEqual([report!.id])
    const imgs = await db.select().from(images).where(eq(images.reportId, report!.id))
    expect(imgs).toHaveLength(2)
    expect(await env.IMAGES.get(imgs[0]!.storagePath)).not.toBeNull()
    expect(replies).toEqual(['บันทึกแล้ว รอตรวจในเว็บ'])
  })

  it('does not reopen a day the owner already confirmed', async () => {
    const db = getDb(env.DB)
    await db.insert(staff).values({ lineUserId: 'U-s2', name: 'พนักงาน', active: true })
    await db.insert(dailyReports).values({ businessDate: '2026-12-10', status: 'confirmed' })
    const { api } = fakeLine()
    const toRead = await handleEvents({ db, images: env.IMAGES, line: api }, [msg('5', 'U-s2', Date.UTC(2026, 11, 10, 12), { id: 't9', type: 'text', text: 'แก้' })])
    expect(toRead).toEqual([])
    const [r] = await db.select().from(dailyReports).where(eq(dailyReports.businessDate, '2026-12-10'))
    expect(r?.status).toBe('confirmed')
  })
})

describe('POST /line/webhook', () => {
  it('accepts a correctly signed body and refuses a bad signature, without login', async () => {
    const body = JSON.stringify({ events: [] })
    const ok = await SELF.fetch('https://x/line/webhook', { method: 'POST', body, headers: { 'x-line-signature': await signBody('test-secret', body) } })
    expect(ok.status).toBe(200)
    const bad = await SELF.fetch('https://x/line/webhook', { method: 'POST', body, headers: { 'x-line-signature': 'nope' } })
    expect(bad.status).toBe(401)
  })
})
