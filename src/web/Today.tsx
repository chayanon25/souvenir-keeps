import { useEffect, useRef, useState } from 'react'
import { businessDateFromReceived, missingDays } from '@/domain/dates'
import type { MonthPnl } from '@/domain/pnl'
import { baht, call } from './lib'
import { Icon, Sea } from './Sea'

const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })

/** Home page: type in today's sales first, see which days are still empty, then this month so far. */
export function Today({ children }: { children?: React.ReactNode }) {
  const today = businessDateFromReceived(new Date())
  const month = today.slice(0, 7)
  const [data, setData] = useState<MonthPnl | null>(null)
  const [date, setDate] = useState(today)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [version, setVersion] = useState(0)
  const salesRef = useRef<HTMLInputElement>(null)
  const [waiting, setWaiting] = useState<{ date: string }[]>([])
  const [allDays, setAllDays] = useState(false)
  const [drafts, setDrafts] = useState<{ total: number; vendor: string }[]>([])

  useEffect(() => {
    fetch(`/api/months/${month}`).then(async (r) => r.ok && setData(await r.json()))
    fetch('/api/review').then(async (r) => r.ok && setWaiting(await r.json()))
    // shortcut: only this month's draft bills (uploads are dated the upload day), add an API if older drafts pile up
    fetch(`/api/months/${month}/entries`).then(async (r) => r.ok && setDrafts(((await r.json()) as { bills: { status: string; total: number; vendor: string }[] }).bills.filter((b) => b.status === 'draft')))
  }, [month, version])

  const missing = data ? missingDays(month, [...data.daily.rows.map((r) => r.date), ...waiting.map((w) => w.date)], today) : []
  const saved = data?.daily.rows.find((r) => r.date === date)

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const sales = Number(salesRef.current!.value)
    try {
      await call('PUT', `/api/days/${date}`, { sales })
      setMsg({ ok: true, text: `บันทึก ${dayLabel(date)} ${baht(sales)} บาท แล้ว` })
      salesRef.current!.value = ''
      setVersion((v) => v + 1)
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
  }

  const todo = (waiting.length ? 1 : 0) + (drafts.length ? 1 : 0) + (missing.length ? 1 : 0)
  const short = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })

  return (
    <>
      <Sea eyebrow={dayLabel(today)} title={!data ? 'วันนี้' : todo ? `วันนี้มี ${todo} เรื่องรอคุณ` : 'วันนี้ไม่มีอะไรค้าง'}
        kpiLabel="ยอดขายเดือนนี้" kpi={data ? baht(data.sales) : undefined} />

      <div className="cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))' }}>
        <form className="card todo" onSubmit={save}>
          <h2>ต้องทำ</h2>
          {waiting.length > 0 && (
            <div className="item"><div className="ico c"><Icon name="check" /></div>
              <div><b>ยอดขาย {waiting.length} วันรอตรวจ</b><span className="sub">{waiting.map((w) => short(w.date)).join(', ')}</span></div>
              <a className="btn" href="#/review">ตรวจ</a></div>
          )}
          {drafts.length > 0 && (
            <div className="item"><div className="ico s"><Icon name="receipt" /></div>
              <div><b>บิลซื้อของ {drafts.length} ใบรอยืนยัน</b><span className="sub">{drafts.map((b) => b.vendor === '(รออ่าน)' ? 'รอ Claude อ่าน' : `${b.vendor} ${baht(b.total)} บาท`).join(' · ')}</span></div>
              <a className="btn ghost" href={`#/month/${month}`}>ดูบิล</a></div>
          )}
          <div className="item"><div className="ico j"><Icon name="cal" /></div>
            <div><b>{missing.length ? `ยังไม่มียอด ${missing.length} วัน` : 'กรอกยอดขาย'}</b>
              {missing.length > 0 ? (
                <div className="chips" style={{ marginTop: 6 }}>
                  {/* newest first; closed days stay "missing" forever, so older ones hide behind a button */}
                  {(allDays ? [...missing].reverse() : [...missing].reverse().slice(0, 7)).map((d) => (
                    <button key={d} type="button" className={`chip ${d === date ? 'on' : ''}`} onClick={() => { setDate(d); setMsg(null); salesRef.current?.focus() }}>{dayLabel(d)}</button>
                  ))}
                  {missing.length > 7 && <button type="button" className="chip" onClick={() => setAllDays((a) => !a)}>{allDays ? 'ซ่อนวันเก่า' : `ดูอีก ${missing.length - 7} วัน`}</button>}
                </div>
              ) : <span className="sub">{data ? 'ครบทุกวันถึงวันนี้แล้ว' : ''}</span>}
            </div><span /></div>
          <div className="quick-row">
            <label>วันที่<input type="date" value={date} max={today} required onChange={(e) => { setDate(e.target.value); setMsg(null) }} /></label>
            <label className="grow">ยอดขาย (บาท)<input ref={salesRef} className="big-input" type="number" inputMode="numeric" min={0} step={1} required placeholder={saved ? `เดิม ${baht(saved.sales)}` : '0'} /></label>
            <button>บันทึก</button>
          </div>
          {saved && !msg && <p className="note">{dayLabel(date)} มียอดแล้ว {baht(saved.sales)} บาท กรอกใหม่ = แก้ยอด</p>}
          {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ok' : 'alert'}>{msg.text}</p>}
          <p className="note">กดวันเพื่อกรอกยอด วันที่ร้านปิดปล่อยว่างได้ ไม่คิดค่าจ้าง</p>
        </form>

        {data && (
          <div className="card">
            <h2>เดือนนี้</h2>
            <div className="facts">
              <div><span className="sub">ยอดขาย</span><strong>{baht(data.sales)}</strong></div>
              <div><span className="sub">ขายเฉลี่ยต่อวันที่เปิด</span><strong>{data.daily.openDays ? baht(Math.round(data.sales / data.daily.openDays)) : '-'}</strong></div>
              <div><span className="sub">{data.profit < 0 ? 'ขายอีกเท่านี้ถึงคุ้มทุน' : 'กำไรตอนนี้'}</span><strong className={data.profit < 0 ? 'neg' : 'pos'}>{baht(Math.abs(data.profit))}</strong></div>
              <div><span className="sub">เปิดร้าน</span><strong>{data.daily.openDays} วัน</strong></div>
              <div><span className="sub">ขายไม่ถึงค่าจ้าง</span><strong className={data.daily.negativeDays ? 'neg' : ''}>{data.daily.negativeDays} วัน</strong></div>
            </div>
            <p className="note">คุ้มทุน = หักค่าเช่าทั้งเดือน ค่าจ้างวันที่เปิด และค่าซื้อของในเดือนนี้แล้ว (ยังไม่รวมค่าจ้างวันที่เหลือ) · <a href={`#/month/${month}`}>ดูรายงานเดือน</a></p>
          </div>
        )}
      </div>

      {children}
    </>
  )
}
