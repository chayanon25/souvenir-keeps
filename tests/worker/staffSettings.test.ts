import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

describe('staff and reader settings', () => {
  it('sets who is owner (gets the morning notice) and refuses bad roles', async () => {
    await seedBase(getDb(env.DB))
    await env.DB.prepare("INSERT INTO staff (line_user_id, name, active) VALUES ('U-test', 'แม่', 1)").run()
    expect(await (await send('PATCH', '/api/staff/U-test', { role: 'owner' })).json()).toMatchObject({ role: 'owner', active: true })
    expect((await send('PATCH', '/api/staff/U-test', { role: 'boss' })).status).toBe(400)
    expect((await send('PATCH', '/api/staff/U-test', {})).status).toBe(400)
  })

  it('says the Mac reads when no AI key is set, and reread sends the day back to wait for it', async () => {
    await seedBase(getDb(env.DB))
    expect(await (await send('GET', '/api/reader')).json()).toEqual({ reader: 'mac' })
    const r = await env.DB.prepare("INSERT INTO daily_reports (business_date, status) VALUES ('2026-08-02', 'pending_review') RETURNING id").first<number>('id')
    expect(await (await send('POST', `/api/review/${r}/reread`)).json()).toEqual({ status: 'received' })
    expect(await env.DB.prepare('SELECT status FROM daily_reports WHERE id = ?').bind(r).first('status')).toBe('received')
    await env.DB.prepare("UPDATE daily_reports SET status = 'confirmed' WHERE id = ?").bind(r).run()
    expect((await send('POST', `/api/review/${r}/reread`)).status).toBe(409)
  })
})
