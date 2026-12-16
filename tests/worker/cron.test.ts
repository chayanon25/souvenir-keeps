import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { dailyReports, staff } from '@/worker/db/schema'
import { backup, notifyOwner } from '@/worker/cron'
import type { LineApi } from '@/worker/line'

const fakeLine = () => {
  const sent: [string, string][] = []
  return { sent, api: { push: async (to: string, text: string) => void sent.push([to, text]) } as unknown as LineApi }
}

describe('backup', () => {
  it('writes every table to R2 as JSON', async () => {
    const db = getDb(env.DB)
    await db.insert(dailyReports).values({ businessDate: '2026-11-30', status: 'confirmed' })
    const key = await backup(env.DB, env.BACKUPS, new Date('2026-12-20T00:00:00Z'))
    expect(key).toBe('backups/2026-12-20.json')
    const dump = await (await env.BACKUPS.get(key))!.json<Record<string, { business_date?: string }[]>>()
    expect(dump.daily_reports!.some((r) => r.business_date === '2026-11-30')).toBe(true)
    expect(Object.keys(dump)).toContain('products')
    expect(Object.keys(dump)).not.toContain('d1_migrations')
  })
})

describe('notifyOwner', () => {
  it('tells only active owners which days wait, and stays quiet when none do', async () => {
    const db = getDb(env.DB)
    const line = fakeLine()
    expect(await notifyOwner(db, line.api)).toBeNull()
    await db.insert(staff).values([{ lineUserId: 'U-owner', name: 'o', role: 'owner', active: true }, { lineUserId: 'U-staff', name: 's', active: true }])
    await db.insert(dailyReports).values([{ businessDate: '2026-12-18', status: 'pending_review' }, { businessDate: '2026-12-19', status: 'received' }, { businessDate: '2026-12-17', status: 'confirmed' }])
    const text = await notifyOwner(db, line.api)
    expect(line.sent.map(([to]) => to)).toEqual(['U-owner'])
    expect(text).toContain('รอตรวจในเว็บ 1 วัน: 2026-12-18')
    expect(text).toContain('ยังไม่ได้อ่านรูป 1 วัน: 2026-12-19')
  })
})
