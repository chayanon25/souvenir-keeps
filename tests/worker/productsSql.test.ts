import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { parseProductsCsv } from '@/worker/import/parseCsv'
import { productsToSql } from '@/worker/import/toSql'

const run = (sql: string) => env.DB.batch(sql.split(';\n').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)))
const get = (code: string) => env.DB.prepare('select name, price, aliases, active from products where code = ?').bind(code).first()

describe('productsToSql', () => {
  it('adds new codes and updates existing ones from the owner CSV', async () => {
    await run(productsToSql(parseProductsCsv('code,name_th,name_my,price,active\nZZ-001,กำไล,လက်ကောက်,100,Y\n')))
    await run(productsToSql(parseProductsCsv('code,name_th,name_my,price,active\nZZ-001,"กำไล, หอย",လက်ကောက်,120,N\nZZ-002,สร้อย,,,Y\n')))
    expect(await get('ZZ-001')).toMatchObject({ name: 'กำไล, หอย', price: 120, aliases: '["လက်ကောက်"]', active: 0 })
    expect(await get('ZZ-002')).toMatchObject({ name: 'สร้อย', price: null, active: 1 })
  })

  it('refuses a bad or repeated code before loading anything', () => {
    expect(() => productsToSql(parseProductsCsv('code,name_th\nBR1,กำไล\n'))).toThrow('BR1')
    expect(() => productsToSql(parseProductsCsv('code,name_th\nBR-001,a\nBR-001,b\n'))).toThrow('ซ้ำ')
  })
})
