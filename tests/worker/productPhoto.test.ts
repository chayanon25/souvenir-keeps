import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { seedBase } from '@/worker/db/seed'

const send = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const upload = (id: number, bytes: Uint8Array<ArrayBuffer>, type = 'image/jpeg') =>
  SELF.fetch(`https://x/api/products/${id}/photos`, { method: 'POST', headers: { 'content-type': type }, body: bytes })
const photos = async () => (await (await SELF.fetch('https://x/api/products')).json<{ photos: { id: number; productId: number }[] }>()).photos

describe('product photos', () => {
  it('adds photos to a product, lists them, and deletes one with its file', async () => {
    await seedBase(getDb(env.DB))
    const p = await (await send('POST', '/api/products', { category: 'MG', name: 'แม่เหล็ก' })).json<{ id: number }>()
    expect((await upload(p.id, new Uint8Array([1, 2, 3]))).status).toBe(200)
    expect((await upload(p.id, new Uint8Array([4, 5, 6]), 'image/png')).status).toBe(200)
    const list = await photos()
    expect(list.map((x) => x.productId)).toEqual([p.id, p.id])
    const [img] = await env.DB.prepare('SELECT storage_path AS path FROM images WHERE id = ?').bind(list[0]!.id).all<{ path: string }>().then((r) => r.results)
    expect((await send('DELETE', `/api/images/${list[0]!.id}`)).status).toBe(200)
    expect((await photos()).map((x) => x.id)).toEqual([list[1]!.id])
    expect(await env.IMAGES.get(img!.path)).toBeNull()
  })

  it('refuses unknown products, non-images, duplicates, and deleting sales or bill photos', async () => {
    await seedBase(getDb(env.DB))
    const p = await (await send('POST', '/api/products', { category: 'MG', name: 'แม่เหล็ก' })).json<{ id: number }>()
    expect((await upload(99999, new Uint8Array([7]))).status).toBe(404)
    expect((await upload(p.id, new Uint8Array([7]), 'text/plain')).status).toBe(400)
    expect((await upload(p.id, new Uint8Array([8]))).status).toBe(200)
    expect((await upload(p.id, new Uint8Array([8]))).status).toBe(409)
    const bill = await (await SELF.fetch('https://x/api/bills/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([9]) })).json<{ id: number }>()
    const billImg = await env.DB.prepare('SELECT id FROM images WHERE bill_id = ?').bind(bill.id).first<number>('id')
    expect((await send('DELETE', `/api/images/${billImg}`)).status).toBe(409)
  })
})
