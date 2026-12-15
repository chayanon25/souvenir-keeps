import { useEffect, useState } from 'react'
import type { MonthPnl } from '@/domain/pnl'

const baht = (n: number) => (n + 0).toLocaleString('th-TH') // + 0 turns -0 into 0
const signed = (n: number) => (n > 0 ? '+' : '') + baht(n)

function thisMonth() {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7)
}

function MonthReport({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const [data, setData] = useState<MonthPnl | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    setError(null)
    fetch(`/api/months/${month}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError(((await r.json()) as { error: string }).error)))
      .catch((e) => setError(String(e)))
  }, [month])

  const label = new Date(`${month}-01T00:00:00`).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
  const summary: [string, number, boolean?][] = data
    ? [
        [`ยอดขายรวม (เปิด ${data.daily.openDays} วัน)`, data.sales],
        [`ค่าจ้างพนักงาน ${data.daily.openDays} วัน`, -data.wages],
        ['ค่าเช่า', -data.rent],
        ...(data.otherExpenses ? [['ค่าใช้จ่ายอื่น', -data.otherExpenses] as [string, number]] : []),
        ...(data.cardFees ? [['ค่าธรรมเนียมบัตร', -data.cardFees] as [string, number]] : []),
        ['คงเหลือก่อนหักค่าซื้อสินค้า', data.beforePurchases, true],
        ['ค่าซื้อสินค้า', -data.purchases],
        ['กำไร/ขาดทุน', data.profit, true],
      ]
    : []

  return (
      <>
        <header>
          <div><p className="sub">สรุปกำไร/ขาดทุน</p><h1>{label}</h1></div>
          <label className="sub">เลือกเดือน<br /><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        </header>

        {error && <p role="alert" className="alert">{error}</p>}
        {!data && !error && <p className="sub">กำลังโหลด...</p>}

        {data && (
          <>
            <div className="grid">
              <div className="card kpi hero"><p>กำไร/ขาดทุน</p><div className="big">{signed(data.profit)}</div></div>
              <div className="card kpi"><p>ยอดขายรวม</p><div className="big">{baht(data.sales)}</div><p>เปิด {data.daily.openDays} วัน</p></div>
              <div className="card kpi"><p>ก่อนหักค่าซื้อสินค้า</p><div className="big">{signed(data.beforePurchases)}</div></div>
              <div className="card kpi"><p>วันที่ติดลบ</p><div className={`big ${data.daily.negativeDays ? 'neg' : ''}`}>{data.daily.negativeDays}</div><p>รวม {baht(data.daily.negativeSum)} บาท</p></div>
            </div>

            <div className="card">
              <h2>สรุป</h2>
              <table><tbody>
                {summary.map(([text, n, bold]) => (
                  <tr key={text} className={bold ? 'total' : ''}><td>{text}</td><td className={`r num ${bold && n < 0 ? 'neg' : ''}`}>{baht(n)}</td></tr>
                ))}
              </tbody></table>
              <p className="note">ค่าซื้อสินค้านับตามเดือนที่จ่ายเงิน เดือนที่ซื้อของมาตุนเยอะจะดูกำไรน้อยกว่าความจริง ให้ดูยอดก่อนหักค่าซื้อสินค้าประกอบ</p>
            </div>

            <div className="card">
              <h2>ยอดขายรายวัน</h2>
              {data.daily.rows.length === 0 ? (
                <p className="sub">ยังไม่มีวันที่ยืนยันในเดือนนี้</p>
              ) : (
                <div className="scroll"><table>
                  <thead><tr><th>วันที่</th><th className="r">ยอดขาย</th><th className="r">ยอดขาย - ค่าจ้าง</th></tr></thead>
                  <tbody>
                    {data.daily.rows.map((r) => (
                      <tr key={r.date}>
                        <td>{Number(r.date.slice(8))}</td>
                        <td className="r num">{baht(r.sales)}</td>
                        <td className={`r num ${r.negative ? 'neg' : 'pos'}`}>{signed(r.margin)}{r.negative && ' ติดลบ'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              <p className="note">วันที่ไม่มีรายงาน = ร้านปิด ไม่คิดค่าจ้าง</p>
            </div>
          </>
        )}
      </>
  )
}

type MonthSummary = { month: string; sales: number; profit: number; beforePurchases: number }

const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })

function Overview() {
  const [months, setMonths] = useState<MonthSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/api/months?to=${thisMonth()}`)
      .then(async (r) => (r.ok ? setMonths(await r.json()) : setError('โหลดข้อมูลไม่สำเร็จ')))
      .catch(() => setError('โหลดข้อมูลไม่สำเร็จ'))
  }, [])

  if (error) return <p role="alert" className="alert">{error}</p>
  if (!months) return <p className="sub">กำลังโหลด...</p>
  const max = Math.max(1, ...months.map((m) => Math.abs(m.profit)))
  const total = months.reduce((s, m) => s + m.profit, 0)
  const best = months.reduce<MonthSummary | null>((b, m) => (!b || m.profit > b.profit ? m : b), null)

  return (
    <>
      <header><div><p className="sub">ภาพรวมร้าน</p><h1>กำไรรายเดือน</h1></div></header>
      <div className="grid">
        <div className="card kpi hero"><p>กำไรรวม {months.length} เดือน</p><div className="big">{signed(total)}</div></div>
        <div className="card kpi"><p>เดือนที่กำไรสูงสุด</p><div className="big">{best ? monthName(best.month) : '-'}</div><p>{best ? signed(best.profit) : ''}</p></div>
        <div className="card kpi"><p>ยอดขายรวม</p><div className="big">{baht(months.reduce((s, m) => s + m.sales, 0))}</div></div>
      </div>
      <div className="card">
        <h2>กำไร/ขาดทุนรายเดือน (บาท)</h2>
        <div className="bars">
          {months.map((m) => (
            <a key={m.month} className="bar" href={`#/month/${m.month}`} aria-label={`${monthName(m.month)} ${signed(m.profit)} บาท เปิดรายงาน`}>
              <span>{monthName(m.month)}</span>
              <i className={m.profit < 0 ? 'loss' : ''} style={{ width: `${(Math.abs(m.profit) / max) * 100}%` }} />
              <span className={`num ${m.profit < 0 ? 'neg' : ''}`}>{signed(m.profit)}</span>
            </a>
          ))}
        </div>
        <p className="note">กดที่แท่งเพื่อดูรายงานของเดือนนั้น · สีส้ม = ขาดทุน · เดือนปัจจุบันยังไม่จบเดือน</p>
      </div>
    </>
  )
}

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return hash
}

export function App() {
  const hash = useHash()
  const month = /^#\/month\/(\d{4}-\d{2})$/.exec(hash)?.[1]
  const onReport = hash.startsWith('#/month')
  return (
    <div className="app">
      <aside>
        <div className="brand"><b>Souvenir Keeps</b><span>หลังบ้านร้าน · ยาง ภูเก็ต</span></div>
        <nav>
          <a href="#/" className={onReport ? '' : 'on'} aria-current={onReport ? undefined : 'page'}>ภาพรวม</a>
          <a href={`#/month/${month ?? thisMonth()}`} className={onReport ? 'on' : ''} aria-current={onReport ? 'page' : undefined}>รายงานเดือน</a>
        </nav>
      </aside>
      <main>
        {onReport ? <MonthReport month={month ?? thisMonth()} setMonth={(m) => (location.hash = `#/month/${m}`)} /> : <Overview />}
      </main>
    </div>
  )
}
