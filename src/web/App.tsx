import { useEffect, useState } from 'react'
import type { MonthPnl } from '@/domain/pnl'

const baht = (n: number) => n.toLocaleString('th-TH')
const signed = (n: number) => (n > 0 ? '+' : '') + baht(n)

function thisMonth() {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7)
}

export function App() {
  const [month, setMonth] = useState(thisMonth())
  const [data, setData] = useState<MonthPnl | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    setError(null)
    fetch(`/api/months/${month}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError(((await r.json()) as { error: string }).error)))
      .catch((e) => setError(String(e)))
  }, [month])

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
    <main className="mx-auto max-w-3xl p-6 text-slate-900">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Souvenir Keeps</h1>
          <p className="text-slate-600">รายงานเดือน</p>
        </div>
        <label className="flex flex-col text-sm">
          เดือน
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="mt-1 rounded border border-slate-300 px-3 py-2 text-base" />
        </label>
      </header>

      {error && <p role="alert" className="rounded bg-red-50 p-4 text-red-800">{error}</p>}
      {!data && !error && <p className="text-slate-500">กำลังโหลด...</p>}

      {data && (
        <>
          <section aria-labelledby="sum" className="mb-8">
            <h2 id="sum" className="mb-2 text-lg font-semibold">สรุป</h2>
            <table className="w-full">
              <tbody>
                {summary.map(([label, n, bold]) => (
                  <tr key={label} className={`border-b border-slate-200 ${bold ? 'font-semibold' : ''}`}>
                    <td className="py-2">{label}</td>
                    <td className={`py-2 text-right tabular-nums ${bold && n < 0 ? 'text-red-700' : ''}`}>{baht(n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-sm text-slate-600">ค่าซื้อสินค้านับตามเดือนที่จ่ายเงิน เดือนที่ซื้อของมาตุนเยอะจะดูกำไรน้อยกว่าความจริง ให้ดูยอดก่อนหักค่าซื้อสินค้าประกอบ</p>
          </section>

          <section aria-labelledby="daily">
            <h2 id="daily" className="mb-2 text-lg font-semibold">ยอดขายรายวัน</h2>
            {data.daily.rows.length === 0 ? (
              <p className="text-slate-500">ยังไม่มีวันที่ยืนยันในเดือนนี้</p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-left text-sm text-slate-600">
                    <th className="py-2">วันที่</th>
                    <th className="py-2 text-right">ยอดขาย</th>
                    <th className="py-2 text-right">ยอดขาย - ค่าจ้าง</th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.rows.map((r) => (
                    <tr key={r.date} className="border-b border-slate-100">
                      <td className="py-1.5">{Number(r.date.slice(8))}</td>
                      <td className="py-1.5 text-right tabular-nums">{baht(r.sales)}</td>
                      <td className={`py-1.5 text-right tabular-nums ${r.negative ? 'font-semibold text-red-700' : ''}`}>
                        {signed(r.margin)}{r.negative && ' ติดลบ'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.daily.negativeDays > 0 && (
              <p className="mt-2 text-sm">ติดลบ {data.daily.negativeDays} วัน รวม {baht(data.daily.negativeSum)} บาท</p>
            )}
          </section>
        </>
      )}
    </main>
  )
}
