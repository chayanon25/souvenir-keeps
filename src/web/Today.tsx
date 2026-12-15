import { useEffect, useRef, useState } from 'react'
import { businessDateFromReceived, missingDays } from '@/domain/dates'
import type { MonthPnl } from '@/domain/pnl'
import { baht, call, signed } from './lib'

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

  useEffect(() => {
    fetch(`/api/months/${month}`).then(async (r) => r.ok && setData(await r.json()))
  }, [month, version])

  const missing = data ? missingDays(month, data.daily.rows.map((r) => r.date), today) : []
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

  return (
    <>
      <header><div><p className="sub">{dayLabel(today)}</p><h1>วันนี้</h1></div></header>

      <form className="card quick" onSubmit={save}>
        <h2>กรอกยอดขาย</h2>
        <div className="quick-row">
          <label>วันที่<input type="date" value={date} max={today} required onChange={(e) => { setDate(e.target.value); setMsg(null) }} /></label>
          <label className="grow">ยอดขาย (บาท)<input ref={salesRef} className="big-input" type="number" inputMode="numeric" min={0} step={1} required placeholder={saved ? `เดิม ${baht(saved.sales)}` : '0'} /></label>
          <button>บันทึก</button>
        </div>
        {saved && !msg && <p className="note">วันนี้มียอดแล้ว {baht(saved.sales)} บาท กรอกใหม่ = แก้ยอด</p>}
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ok' : 'alert'}>{msg.text}</p>}
      </form>

      {data && (
        <>
          <div className="card">
            <h2>ยังไม่มียอด {missing.length ? `(${missing.length} วัน)` : ''}</h2>
            {missing.length === 0 ? <p className="sub">ครบทุกวันถึงวันนี้แล้ว</p> : (
              <>
                <div className="chips">
                  {missing.map((d) => (
                    <button key={d} type="button" className={`chip ${d === date ? 'on' : ''}`} onClick={() => { setDate(d); setMsg(null); salesRef.current?.focus() }}>{dayLabel(d)}</button>
                  ))}
                </div>
                <p className="note">กดวันเพื่อกรอกยอด วันที่ร้านปิดปล่อยว่างได้ ไม่คิดค่าจ้าง</p>
              </>
            )}
          </div>

          <div className="grid">
            <div className="card kpi"><p>ยอดขายเดือนนี้</p><div className="big">{baht(data.sales)}</div><p>{data.daily.openDays} วันที่มียอด</p></div>
            <div className="card kpi"><p>กำไรเดือนนี้ถึงตอนนี้</p><div className={`big ${data.profit < 0 ? 'neg' : ''}`}>{signed(data.profit)}</div><p>หักค่าเช่าเต็มเดือนแล้ว</p></div>
            <div className="card kpi"><p>วันที่ขายไม่ถึงค่าจ้าง</p><div className={`big ${data.daily.negativeDays ? 'neg' : ''}`}>{data.daily.negativeDays}</div><p><a href={`#/month/${month}`}>ดูรายงานเดือน</a></p></div>
          </div>
        </>
      )}

      {children}
    </>
  )
}
