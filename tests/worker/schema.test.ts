import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { getDb } from '@/worker/db/client'
import { categories, dailyReports, images, products } from '@/worker/db/schema'

const db = () => getDb(env.DB)

async function withCategory() {
  await db().insert(categories).values({ code: 'BR', name: 'Bracelets' }).onConflictDoNothing()
}

describe('D1 schema', () => {
  it('stores a product with nullable price and JSON aliases', async () => {
    await withCategory()
    await db().insert(products).values({ code: 'BR-001', category: 'BR', name: 'Bead bracelet', aliases: ['กำไล', 'bracelet'], price: null })
    const [row] = await db().select().from(products).where(eq(products.code, 'BR-001'))
    expect(row?.price).toBeNull()
    expect(row?.aliases).toEqual(['กำไล', 'bracelet'])
    expect(row?.active).toBe(true)
  })

  it('rejects a duplicate product code', async () => {
    await withCategory()
    await db().insert(products).values({ code: 'BR-002', category: 'BR', name: 'A' })
    await expect(db().insert(products).values({ code: 'BR-002', category: 'BR', name: 'B' })).rejects.toThrow()
  })

  it('rejects a second report for the same business date', async () => {
    await db().insert(dailyReports).values({ businessDate: '2026-12-01' })
    await expect(db().insert(dailyReports).values({ businessDate: '2026-12-01' })).rejects.toThrow()
  })

  it('rejects the same image twice', async () => {
    const img = { source: 'line' as const, storagePath: 'images/2026/12/abc.jpg', sha256: 'abc', receivedAt: Date.now() }
    await db().insert(images).values(img)
    await expect(db().insert(images).values({ ...img, storagePath: 'other' })).rejects.toThrow()
  })
})
