import { useEffect, useState } from 'react'
import { baht, call } from './lib'

type Rate = { id: number; kind: 'rent' | 'daily_wage' | 'card_fee_pct'; amount: number; effectiveFromMonth: string; months: number[] | null }
type Staff = { id: number; lineUserId: string; name: string; active: boolean; role: 'staff' | 'owner' }
type Audit = { id: number; tableName: string; rowId: string; action: string; before: unknown; after: unknown; by: string; at: number }

const KIND = { rent: 'ค่าเช่า (บาท/เดือน)', daily_wage: 'ค่าจ้าง (บาท/วัน)', card_fee_pct: 'ค่าธรรมเนียมบัตร (%)' }
const TABLE = { daily_reports: 'ยอดขายรายวัน', purchase_bills: 'บิลซื้อ', expenses: 'ค่าใช้จ่าย', products: 'สินค้า', rate_settings: 'อัตรา', staff: 'พนักงาน', month_closings: 'ปิดเดือน', sale_lines: 'รายการขาย', images: 'รูป' } as Record<string, string>
const ACTION = { insert: 'เพิ่ม', update: 'แก้', delete: 'ลบ', confirm: 'ยืนยัน/ปิด', reopen: 'เปิดใหม่' } as Record<string, string>
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

const monthsText = (m: number[] | null) => (m === null ? 'ทุกเดือน' : m.map((n) => MONTHS[n - 1]).join(' '))
const brief = (v: unknown) => (v === null || v === undefined ? '' : JSON.stringify(v).slice(0, 120))

/** Rates the monthly report uses, and the history of every change made on the website. */
export function Settings() {
  const [rates, setRates] = useState<Rate[] | null>(null)
  const [people, setPeople] = useState<Staff[]>([])
  const [log, setLog] = useState<Audit[]>([])
  const [reader, setReader] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    fetch('/api/rates').then(async (r) => (r.ok ? setRates(await r.json()) : setError('โหลดอัตราไม่สำเร็จ')))
    fetch('/api/staff').then(async (r) => r.ok && setPeople(await r.json()))
    fetch('/api/reader').then(async (r) => r.ok && setReader((await r.json<{ reader: string }>()).reader))
    fetch('/api/audit').then(async (r) => r.ok && setLog(await r.json()))
  }, [version])

  const run = async (job: () => Promise<unknown>) => {
    setError(null)
    try {
      await job()
      setVersion((v) => v + 1)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    }
  }

  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value
    const picked = [...f.querySelectorAll<HTMLInputElement>('input[name=m]:checked')].map((i) => Number(i.value))
    if (await run(() => call('POST', '/api/rates', { kind: val('kind'), amount: Number(val('amount')), effectiveFromMonth: val('from'), months: picked.length ? picked : null }))) f.reset()
  }

  return (
    <>
      <header><div><p className="sub">ตั้งค่า</p><h1>อัตรา พนักงาน และประวัติการแก้</h1></div></header>
      {error && <p role="alert" className="alert">{error}</p>}

      <div className="card">
        <h2>อัตราที่ใช้คำนวณ</h2>
        {!rates ? <p className="sub">กำลังโหลด...</p> : (
          <div className="scroll"><table>
            <thead><tr><th>รายการ</th><th className="r">อัตรา</th><th>เริ่มเดือน</th><th>ใช้กับเดือน</th><th /></tr></thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id}>
                  <td>{KIND[r.kind]}</td><td className="r num">{baht(r.amount)}</td><td className="num">{r.effectiveFromMonth}</td><td>{monthsText(r.months)}</td>
                  <td className="r"><button className="link" onClick={() => confirm(`ลบ${KIND[r.kind]} ${baht(r.amount)} ที่เริ่ม ${r.effectiveFromMonth}?`) && run(() => call('DELETE', `/api/rates/${r.id}`))}>ลบ</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="note">เดือนหนึ่งใช้อัตราที่เริ่มล่าสุดก่อนหรือในเดือนนั้น เปลี่ยนอัตรา = เพิ่มอันใหม่ที่เริ่มเดือนใหม่ ไม่ต้องลบอันเก่า เดือนเก่าจะยังคิดตามอัตราเดิม</p>

        <h3>เพิ่มอัตรา</h3>
        <form className="row" onSubmit={add}>
          <label>รายการ<select name="kind">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>อัตรา<input name="amount" type="number" inputMode="numeric" min={0} step={1} required /></label>
          <label>เริ่มเดือน<input name="from" type="month" required /></label>
          <fieldset className="months"><legend>ใช้กับเดือน (ไม่ติ๊ก = ทุกเดือน)</legend>
            {MONTHS.map((m, i) => <label key={m} className="check"><input type="checkbox" name="m" value={i + 1} />{m}</label>)}
          </fieldset>
          <button>เพิ่ม</button>
        </form>
      </div>

      <div className="card">
        <h2>พนักงานในไลน์</h2>
        {people.length === 0 ? <p className="sub">ยังไม่มีใครทักไลน์ร้าน</p> : (
          <div className="scroll"><table>
            <thead><tr><th>ชื่อในไลน์</th><th>สถานะ</th><th>หน้าที่</th><th /></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td><td>{p.active ? 'ส่งยอดได้' : 'รออนุมัติ / ปิดสิทธิ์'}</td>
                  <td><button className="link" onClick={() => confirm(p.role === 'owner' ? `ให้ ${p.name} เป็นพนักงาน (ไม่รับแจ้งเตือนตอนเช้า)?` : `ให้ ${p.name} เป็นเจ้าของ (รับแจ้งเตือนตอนเช้า)?`) && run(() => call('PATCH', `/api/staff/${encodeURIComponent(p.lineUserId)}`, { role: p.role === 'owner' ? 'staff' : 'owner' }))}>{p.role === 'owner' ? 'เจ้าของ' : 'พนักงาน'}</button></td>
                  <td className="r"><button className="link" onClick={() => confirm(`${p.active ? 'ปิดสิทธิ์' : 'อนุมัติ'} ${p.name}?`) && run(() => call('PATCH', `/api/staff/${encodeURIComponent(p.lineUserId)}`, { active: !p.active }))}>{p.active ? 'ปิดสิทธิ์' : 'อนุมัติ'}</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="note">ใครทักไลน์ร้านจะขึ้นที่นี่ ระบบอ่านยอดเฉพาะคนที่อนุมัติแล้ว · กดที่หน้าที่เพื่อสลับ เจ้าของจะได้แจ้งเตือนทางไลน์ตอน 8 โมงเช้าเมื่อมีวันรอตรวจ</p>
      </div>

      <div className="card">
        <h2>ตัวอ่านรูปยอดขาย</h2>
        <p>{reader === null ? 'กำลังโหลด...' : reader === 'mac'
          ? 'Claude บน Mac อ่านทุกคืน 22.30-00.00 (ทุก 15 นาที) หรือพิมพ์ "อ่านยอดที่รอ" บน Mac เพื่ออ่านทันที'
          : 'Gemini อ่านอัตโนมัติทุก 5 นาที'}</p>
        <p className="note">Mac ต้องเปิดอยู่และเปิดแอป Claude ไว้ตอนกลางคืน ถ้าปิดไว้ รูปจะรออ่านในรอบถัดไป</p>
      </div>

      <div className="card">
        <h2>ประวัติการแก้ (100 รายการล่าสุด)</h2>
        {log.length === 0 ? <p className="sub">ยังไม่มีการแก้</p> : (
          <div className="scroll"><table>
            <thead><tr><th>เวลา</th><th>ส่วน</th><th>ทำอะไร</th><th>ก่อน</th><th>หลัง</th><th>โดย</th></tr></thead>
            <tbody>
              {log.map((a) => (
                <tr key={a.id}>
                  <td className="num">{new Date(a.at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{TABLE[a.tableName] ?? a.tableName} {a.rowId}</td><td>{ACTION[a.action] ?? a.action}</td>
                  <td className="code">{brief(a.before)}</td><td className="code">{brief(a.after)}</td><td>{a.by}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  )
}
