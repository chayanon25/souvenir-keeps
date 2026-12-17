import { useEffect, useState } from 'react'
import { baht, call } from './lib'
import { Sea } from './Sea'
import { Confirm, type Ask } from './Confirm'

type DaySummary = { id: number; date: string; status: string; writtenTotal: number | null; lines: number; needsReview: number; photos: number }
type Line = {
  id: number; product: number | null; rawText: string; rawTextTh: string | null; qty: number; unitPrice: number; lineTotal: number
  paymentMethod: 'cash' | 'transfer' | 'card'; confidence: number; candidates: { productId: number }[]; resolvedBy: 'ai' | 'staff' | 'owner' | null; needsReview: boolean
}
type Message = { id: number; type: 'text' | 'image'; text: string | null; imageId: number | null; senderId: string | null; sender: string | null; approved: boolean | null }
type Day = { report: { id: number; businessDate: string; status: string; writtenTotal: number | null }; lines: Line[]; messages: Message[]; difference: number | null; canConfirm: boolean }
type Product = { id: number; code: string; name: string; price: number | null; active: boolean }

const STATUS: Record<string, string> = { received: 'รออ่านรูป', parsed: 'อ่านแล้ว', parse_failed: 'อ่านไม่สำเร็จ', pending_review: 'รอตรวจ' }
const PAY = { cash: 'เงินสด', transfer: 'โอน', card: 'บัตร' }
const WHO = { ai: 'AI ระบุ', staff: 'พนักงานยืนยัน', owner: 'เจ้าของเลือก' }
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })

/** Days read from LINE photos: check each line against the photo, fix codes, then confirm the whole day once. */
export function Review() {
  const [days, setDays] = useState<DaySummary[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [day, setDay] = useState<Day | null>(null)
  const [catalog, setCatalog] = useState<Product[]>([])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [version, setVersion] = useState(0)
  const [ask, setAsk] = useState<Ask | null>(null)

  useEffect(() => {
    fetch('/api/review').then(async (r) => r.ok && setDays(await r.json()))
    fetch('/api/products').then(async (r) => r.ok && setCatalog(((await r.json()) as { products: Product[] }).products.filter((p) => p.active)))
  }, [version])
  // No list step: open the chosen day, else the oldest waiting one
  const current = openId !== null && days?.some((d) => d.id === openId) ? openId : (days?.[0]?.id ?? null)
  useEffect(() => {
    if (current === null) return setDay(null)
    fetch(`/api/review/${current}`).then(async (r) => r.ok && setDay(await r.json()))
  }, [current, version])

  const act = async (job: () => Promise<unknown>, done?: string) => {
    setMsg(null)
    try {
      await job()
      if (done) setMsg({ ok: true, text: done })
      setVersion((v) => v + 1)
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
  }
  const confirmDay = (accept = false) =>
    act(async () => {
      await call('POST', `/api/review/${day!.report.id}/confirm`, accept ? { acceptDifference: true } : undefined)
      setOpenId(null)
    }, `ยืนยัน ${dayLabel(day!.report.businessDate)} แล้ว เข้ายอดจริงแล้ว`)

  if (!days) return <p className="sub">กำลังโหลด...</p>
  const name = (id: number) => catalog.find((p) => p.id === id)
  const pending = [...new Map((day?.messages ?? []).filter((m) => m.approved === false && m.senderId).map((m) => [m.senderId!, m.sender ?? m.senderId!])).entries()]

  return (
    <>
      <Sea eyebrow={<><a href="#/">กลับหน้าแรก</a> · จากไลน์</>} title={day ? `ตรวจยอด ${dayLabel(day.report.businessDate)}` : 'ไม่มีอะไรรอตรวจ'} kpiLabel={day ? 'รวมที่อ่านได้' : 'วันรอตรวจ'} kpi={day ? baht(day.lines.reduce((t, l) => t + l.lineTotal, 0)) : String(days.length)} />
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ok' : 'alert'}>{msg.text}</p>}

      {days.length === 0 && <div className="card"><p className="sub">ไม่มีวันที่รอตรวจ</p></div>}
      {days.length > 1 && (
        <nav className="chips" aria-label="วันที่รอตรวจ">
          {days.map((d) => (
            <button key={d.id} type="button" className={`chip${d.id === current ? ' on' : ''}`} aria-current={d.id === current ? 'true' : undefined} onClick={() => { setMsg(null); setOpenId(d.id) }}>
              {dayLabel(d.date)} · {STATUS[d.status] ?? d.status}
            </button>
          ))}
        </nav>
      )}

      {day && (
        <>

          {pending.length > 0 && (
            <div className="alert">
              มีข้อความจากคนที่ยังไม่อนุมัติเป็นพนักงาน AI จะไม่อ่านข้อความของคนนี้
              {pending.map(([id, who]) => (
                <button key={id} className="secondary" onClick={() => confirm(`อนุมัติ ${who} เป็นพนักงาน?`) && act(() => call('PATCH', `/api/staff/${encodeURIComponent(id)}`, { active: true }), `อนุมัติ ${who} แล้ว กดให้ AI อ่านใหม่ได้`)}>อนุมัติ {who}</button>
              ))}
            </div>
          )}

          <div className="review">
            <div className="card shots">
              <h2>รูปและข้อความ <span className="tag">{STATUS[day.report.status] ?? day.report.status}</span></h2>
              {day.messages.map((m) => m.type === 'image'
                ? <a key={m.id} href={`/api/images/${m.imageId}`} target="_blank" rel="noreferrer"><img src={`/api/images/${m.imageId}`} alt={`รูปจาก ${m.sender ?? 'ไลน์'} กดเพื่อดูเต็มจอ`} loading="lazy" /></a>
                : <p key={m.id} className="bubble"><span className="sub">{m.sender}</span><br />{m.text}</p>)}
            </div>

            <div className="card">
              <h2>รายการที่อ่านได้</h2>
              {day.lines.length === 0 ? <p className="sub">ยังไม่มีรายการ {day.report.status === 'parse_failed' ? 'AI อ่านไม่สำเร็จ ลองกดอ่านใหม่' : ''}</p> : (
                <div className="lines">
                  {day.lines.map((l) => {
                    const firsts = l.candidates.map((c) => c.productId)
                    const options = [...firsts.map(name).filter(Boolean), ...catalog.filter((p) => !firsts.includes(p.id))] as Product[]
                    const save = (patch: Record<string, unknown>) => act(() => call('PATCH', `/api/sale-lines/${l.id}`, patch))
                    return (
                      <div key={l.id} className={`line${l.product === null ? ' needs' : ''}`}>
                        <p className="written">{l.rawText}{l.rawTextTh && <span className="sub"> · แปล: {l.rawTextTh}</span>}<span className="sub"> · {l.resolvedBy ? WHO[l.resolvedBy] : `ไม่แน่ใจ ${l.confidence}%`}</span></p>
                        <label>สินค้า<select aria-label={`สินค้าของ ${l.rawText}`} value={l.product ?? ''} onChange={(e) => save({ product: e.target.value ? Number(e.target.value) : null })}>
                          <option value="">เลือกรหัส...</option>
                          {options.map((p, i) => <option key={p.id} value={p.id}>{i < firsts.length ? '* ' : ''}{p.code} {p.name}{p.price !== null ? ` (${p.price})` : ''}</option>)}
                        </select></label>
                        <label>จำนวน<input aria-label="จำนวน" type="number" min={1} step={1} defaultValue={l.qty} onBlur={(e) => Number(e.target.value) !== l.qty && save({ qty: Number(e.target.value) })} /></label>
                        <label>ราคา<input aria-label="ราคาต่อชิ้น" type="number" min={0} step={1} defaultValue={l.unitPrice} onBlur={(e) => Number(e.target.value) !== l.unitPrice && save({ unitPrice: Number(e.target.value) })} /></label>
                        <label>จ่าย<select aria-label="ช่องทางจ่าย" value={l.paymentMethod} onChange={(e) => save({ paymentMethod: e.target.value })}>{Object.entries(PAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                        <button type="button" className="link" onClick={() => setAsk({ title: `ลบรายการ "${l.rawText}"?`, body: `${l.qty} x ${baht(l.unitPrice)} บาท จะไม่นับในยอดวันนี้`, yes: 'ลบรายการ', run: async () => { await call('DELETE', `/api/sale-lines/${l.id}`); setVersion((v) => v + 1) } })}>ลบ</button>
                      </div>
                    )
                  })}
                </div>
              )}
              <h3>เพิ่มรายการที่ขาด</h3>
              <form className="row" onSubmit={(e) => {
                e.preventDefault()
                const f = e.currentTarget
                const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value
                act(async () => {
                  await call('POST', `/api/review/${day.report.id}/lines`, { rawText: v('rawText'), product: v('product') ? Number(v('product')) : null, qty: Number(v('qty')), unitPrice: Number(v('unitPrice')), paymentMethod: v('pay') })
                  f.reset()
                }, 'เพิ่มรายการแล้ว')
              }}>
                <label>สินค้า<select name="product" defaultValue="">
                  <option value="">เลือกรหัส...</option>
                  {catalog.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}{p.price !== null ? ` (${p.price})` : ''}</option>)}
                </select></label>
                <label>ที่เขียนในสมุด<input name="rawText" placeholder="ไม่ใส่ก็ได้" /></label>
                <label>จำนวน<input name="qty" type="number" inputMode="numeric" min={1} step={1} required defaultValue={1} style={{ width: '5rem' }} /></label>
                <label>ราคา<input name="unitPrice" type="number" inputMode="numeric" min={0} step={1} required style={{ width: '6rem' }} /></label>
                <label>จ่าย<select name="pay" defaultValue="cash">{Object.entries(PAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <button>เพิ่ม</button>
              </form>
              <p className="note">* = ตัวเลือกที่ AI เสนอ · ไม่มีรหัสที่ตรง: เพิ่มสินค้าใหม่ในหน้าสินค้าก่อน แล้วกลับมาเลือก · ชื่อที่พนักงานเขียนจะถูกเก็บเป็นชื่อเล่นของรหัสที่เลือก</p>

              <table><tbody>
                <tr><td>ผลรวมรายการ</td><td className="r num">{baht(day.lines.reduce((s, l) => s + l.lineTotal, 0))}</td></tr>
                <tr><td>ยอดที่เขียนในสมุด</td><td className="r num">{day.report.writtenTotal === null ? '-' : baht(day.report.writtenTotal)}</td></tr>
                {day.difference ? <tr className="total"><td>ต่างกัน</td><td className="r num neg">{baht(day.difference)}</td></tr> : null}
              </tbody></table>

              <div className="actions">
                <button className="primary" disabled={!day.canConfirm} onClick={() => (day.difference ? confirm(`ผลรวมต่างจากสมุด ${baht(day.difference)} บาท ยืนยันตามรายการที่อ่านได้?`) && confirmDay(true) : confirmDay())}>ยืนยันทั้งวัน</button>
                <button className="secondary" onClick={() => act(async () => { const r = await call<{ status: string }>('POST', `/api/review/${day.report.id}/reread`); return r }, 'ส่งกลับไปอ่านใหม่แล้ว (ถ้าใช้ Mac จะอ่านรอบกลางคืน)')}>อ่านใหม่</button>
                <button className="secondary" onClick={() => confirm('บันทึกว่าวันนี้ร้านปิด? ไม่คิดค่าจ้าง') && act(async () => { await call('POST', `/api/review/${day.report.id}/closed`); setOpenId(null) }, 'บันทึกว่าร้านปิดแล้ว')}>ร้านปิดวันนี้</button>
              </div>
              {!day.canConfirm && <p className="note">ยืนยันได้เมื่อทุกรายการมีรหัสสินค้าแล้ว</p>}
            </div>
          </div>
        </>
      )}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </>
  )
}
