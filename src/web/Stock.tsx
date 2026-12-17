import { useEffect, useState } from 'react'
import { call } from './lib'
import { Sea, ShopTabs } from './Sea'
import { Confirm, fail, type Ask } from './Confirm'

type Count = { id: number; product: number; code: string; name: string; qty: number; date: string }
type Row = { product: number; code: string; name: string; active: boolean; received: number; sold: number; sold30: number; lastCount: { date: string; qty: number } | null; onHand: number | null }

/** Stock per code: received from confirmed bills, sold from confirmed days, on hand only after a count. */
export function Stock() {
  const [data, setData] = useState<{ today: string; rows: Row[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [sort, setSort] = useState<'code' | 'best' | 'slow'>('code')
  const [version, setVersion] = useState(0)
  const [counts, setCounts] = useState<Count[]>([])
  const [editId, setEditId] = useState<number | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)

  useEffect(() => {
    fetch('/api/stock').then(async (r) => (r.ok ? setData(await r.json()) : setError('โหลดสต็อกไม่สำเร็จ')))
    fetch('/api/stock/counts').then(async (r) => r.ok && setCounts(await r.json()))
  }, [version])

  if (!data) return error ? <p role="alert" className="alert">{error}</p> : <p className="sub">กำลังโหลด...</p>

  const rows = data.rows.filter((r) => r.active)
  const shown = sort === 'code' ? rows : [...rows].sort((a, b) => (sort === 'best' ? b.sold30 - a.sold30 : a.sold30 - b.sold30))
  const neverCounted = rows.filter((r) => !r.lastCount).length

  const saveCounts = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    const date = (f.elements.namedItem('date') as HTMLInputElement).value
    const counts = rows.flatMap((r) => {
      const v = (f.elements.namedItem(`c${r.product}`) as HTMLInputElement).value.trim()
      return v === '' ? [] : [{ product: r.product, qty: Number(v) }]
    })
    setError(null)
    if (!counts.length) return setError('ยังไม่ได้กรอกจำนวนที่นับ')
    try {
      await call('POST', '/api/stock/counts', { date, counts })
      setNotice(`บันทึกการนับ ${counts.length} รหัสแล้ว`)
      f.reset()
      setVersion((v) => v + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const saveCount = (id: number) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value
    setError(null)
    try {
      await call('PATCH', `/api/stock/counts/${id}`, { date: v('date'), qty: Number(v('qty')) })
      setEditId(null)
      setNotice('แก้การนับแล้ว')
      setVersion((x) => x + 1)
    } catch (err) {
      setError(fail(err))
    }
  }

  return (
    <>
      <Sea eyebrow="รับเข้า ขายออก คงเหลือ" title="สินค้า"><ShopTabs on="stock" /></Sea>
      {error && <p role="alert" className="alert">{error}</p>}
      {notice && <p role="status" className="ok">{notice}</p>}
      <div className="card">
        <div className="row-head">
          <h2>สินค้าที่ยังขาย ({rows.length})</h2>
          <label className="sub">เรียง <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="code">ตามรหัส</option>
            <option value="best">ขายดี (30 วัน)</option>
            <option value="slow">ขายไม่ออก (30 วัน)</option>
          </select></label>
        </div>
        <form onSubmit={saveCounts}>
          <div className="scroll"><table>
            <thead><tr><th>รหัส</th><th>ชื่อ</th><th className="r">รับเข้า</th><th className="r">ขายออก</th><th className="r">ขาย 30 วัน</th><th>นับล่าสุด</th><th className="r">คงเหลือ</th><th className="r">นับได้</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.product}>
                  <td className="num">{r.code}</td><td>{r.name}</td>
                  <td className="r num">{r.received}</td><td className="r num">{r.sold}</td><td className="r num">{r.sold30}</td>
                  <td>{r.lastCount ? `${r.lastCount.date.slice(8)}/${r.lastCount.date.slice(5, 7)} = ${r.lastCount.qty}` : '-'}</td>
                  <td className="r num">{r.onHand === null ? <span className="sub">ยังไม่นับ</span> : r.onHand < 0 ? <span className="tag">{r.onHand}</span> : r.onHand}</td>
                  <td className="r"><input name={`c${r.product}`} type="number" inputMode="numeric" min={0} step={1} aria-label={`จำนวนที่นับ ${r.code}`} style={{ width: '5.5rem' }} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="row">
            <label>วันที่นับ<input name="date" type="date" required defaultValue={data.today} /></label>
            <button>บันทึกการนับ</button>
          </div>
        </form>
        <p className="note">
          รับเข้า = รายการในบิลที่ยืนยันและมีรหัส · ขายออก = รายการขายในวันที่ยืนยันและมีรหัส · คงเหลือขึ้นหลังนับครั้งแรก (นับตอนปิดร้าน ของที่ขายวันนั้นถือว่านับแล้ว)
          · ของที่ไม่มีบิล เช่น สร้อยที่ทำเอง ให้ปรับด้วยการนับ{neverCounted > 0 && ` · ยังไม่เคยนับ ${neverCounted} รหัส`} · คงเหลือติดลบ = ขายเกินที่รับเข้า ควรนับใหม่
        </p>
      </div>

      <details className="card">
        <summary><h2>การนับที่บันทึกแล้ว ({counts.length})</h2></summary>
        {counts.length === 0 ? <p className="sub">ยังไม่เคยนับ</p> : (
          <div className="scroll"><table>
            <thead><tr><th>วันที่นับ</th><th>รหัส</th><th>ชื่อ</th><th className="r">นับได้</th><th /></tr></thead>
            <tbody>
              {counts.map((x) => editId === x.id ? (
                <tr key={x.id}><td colSpan={5}>
                  <form className="row" onSubmit={saveCount(x.id)}>
                    <span className="num">{x.code} {x.name}</span>
                    <label>วันที่นับ<input name="date" type="date" required defaultValue={x.date} /></label>
                    <label>นับได้<input name="qty" type="number" inputMode="numeric" min={0} step={1} required defaultValue={x.qty} style={{ width: '6rem' }} /></label>
                    <button>บันทึก</button>
                    <button type="button" className="secondary" onClick={() => setEditId(null)}>ยกเลิก</button>
                  </form>
                </td></tr>
              ) : (
                <tr key={x.id}>
                  <td className="num">{x.date}</td><td className="num">{x.code}</td><td>{x.name}</td><td className="r num">{x.qty}</td>
                  <td className="r">
                    <button className="link" onClick={() => setEditId(x.id)}>แก้</button>
                    <button className="link" onClick={() => setAsk({ title: `ลบการนับ ${x.code} วันที่ ${x.date}?`, body: 'คงเหลือจะคิดจากการนับครั้งก่อนหน้าแทน ลบแล้วกู้คืนไม่ได้', yes: 'ลบการนับ', run: async () => { await call('DELETE', `/api/stock/counts/${x.id}`); setNotice('ลบการนับแล้ว'); setVersion((v) => v + 1) } })}>ลบ</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="note">แสดง 200 รายการล่าสุด</p>
      </details>
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </>
  )
}
