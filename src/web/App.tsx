import { useEffect, useState } from 'react'
import type { MonthPnl } from '@/domain/pnl'
import { baht, call, signed, shrinkPhoto } from './lib'
import { download, toCsv, type Cell } from './csv'
import { Products } from './Products'
import { Stock } from './Stock'
import { Settings } from './Settings'
import { Today } from './Today'
import { Review } from './Review'
import { Icon, Sea } from './Sea'
import { Confirm, type Ask } from './Confirm'


function thisMonth() {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7)
}


type Entries = { bills: { id: number; date: string; vendor: string; total: number; hasReceipt: boolean; status: string; imageIds: number[]; lines: { id: number; rawText: string; product: number | null; qty: number; unitCost: number }[] }[]; expenses: { id: number; date: string; amount: number; note: string | null; tag: string | null }[] }

const EXPENSE_TAGS = ['ไฟ', 'น้ำ', 'ถุง/บรรจุภัณฑ์', 'ขนส่ง', 'อื่นๆ']

const dayOf = (d: string) => Number(d.slice(8))
const shiftMonth = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }

/** Forms for the owner to type in day totals, purchase bills and other expenses for one month. */
function EntryForms({ month, onChange, version }: { month: string; onChange: () => void; version: number }) {
  const [entries, setEntries] = useState<Entries | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [codes, setCodes] = useState<{ id: number; code: string; name: string }[]>([])
  const [extra, setExtra] = useState<Record<number, number>>({})
  const [vendors, setVendors] = useState<string[]>([])
  const [editExp, setEditExp] = useState<number | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  const defaultDate = today.startsWith(month) ? today : `${month}-01`

  useEffect(() => {
    fetch(`/api/months/${month}/entries`).then(async (r) => r.ok && setEntries(await r.json()))
  }, [month, version])
  useEffect(() => {
    fetch('/api/products').then(async (r) => {
      if (!r.ok) return
      const d = (await r.json()) as { products: { id: number; code: string; name: string; active: boolean }[]; suppliers: { name: string }[] }
      setCodes(d.products.filter((p) => p.active))
      setVendors(d.suppliers.map((x) => x.name))
    })
  }, [])
  // Bill lines from the form: rows with no qty are skipped
  const linesOf = (f: HTMLFormElement, n: number) => Array.from({ length: n }, (_, i) => {
    const v = (k: string) => (f.elements.namedItem(`${k}${i}`) as HTMLInputElement).value.trim()
    return v('q') === '' ? null : { rawText: v('t'), product: v('p') === '' ? null : Number(v('p')), qty: Number(v('q')), unitCost: Number(v('u') || 0) }
  }).filter((l) => l !== null)

  const run = (job: () => Promise<unknown>) => async (e?: React.FormEvent<HTMLFormElement>) => {
    e?.preventDefault()
    const form = e?.currentTarget
    setError(null)
    try {
      await job()
      form?.reset()
      onChange()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  const field = (e: React.FormEvent<HTMLFormElement>, name: string) => (e.currentTarget.elements.namedItem(name) as HTMLInputElement)
  const remove = (what: string, path: string) => () => setAsk({ title: `ลบ${what}นี้?`, body: 'ลบแล้วกู้คืนไม่ได้', yes: `ลบ${what}`, run: async () => { await call('DELETE', path); onChange() } })
  const tagSelect = (value?: string | null) => (
    <label>หมวด<select name="tag" defaultValue={value ?? ''}>
      <option value="">-</option>
      {EXPENSE_TAGS.map((t) => <option key={t} value={t}>{t}</option>)}
    </select></label>
  )

  return (
    <div className="card">
      <h2>กรอกข้อมูล</h2>
      {error && <p role="alert" className="alert">{error}</p>}

      <h3>ยอดขายรายวัน</h3>
      <form className="row" onSubmit={(e) => { const f = e; return run(() => call('PUT', `/api/days/${field(f, 'date').value}`, { sales: Number(field(f, 'sales').value) }))(e) }}>
        <label>วันที่<input name="date" type="date" required defaultValue={defaultDate} min={`${month}-01`} max={`${month}-31`} /></label>
        <label>ยอดขาย (บาท)<input name="sales" type="number" inputMode="numeric" min={0} step={1} required /></label>
        <button>บันทึก</button>
      </form>
      <p className="note">กรอกวันเดิมซ้ำ = แก้ยอดของวันนั้น · ลบวันได้จากตารางยอดขายรายวัน</p>

      <h3>บิลซื้อสินค้า</h3>
      <form className="row" onSubmit={(e) => { const f = e; return run(() => call('POST', '/api/bills', { date: field(f, 'date').value, vendor: field(f, 'vendor').value, total: Number(field(f, 'total').value), hasReceipt: field(f, 'receipt').checked }))(e) }}>
        <label>วันที่<input name="date" type="date" required defaultValue={defaultDate} /></label>
        <label>ร้านที่ซื้อ<input name="vendor" required list="vendor-list" /></label>
        <datalist id="vendor-list">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        <label>ยอดเงิน (บาท)<input name="total" type="number" inputMode="numeric" min={0} step={1} required /></label>
        <label className="check"><input name="receipt" type="checkbox" defaultChecked />มีบิล</label>
        <button>เพิ่ม</button>
      </form>
      <label className="upload">ส่งรูปบิล (Claude บน Mac อ่านให้ตอนกลางคืน)
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          const input = e.currentTarget
          if (file) run(async () => {
            const photo = await shrinkPhoto(file)
            const r = await fetch('/api/bills/photo', { method: 'POST', headers: { 'content-type': photo.type }, body: photo })
            const d = (await r.json().catch(() => ({}))) as { error?: string }
            input.value = ''
            if (!r.ok) throw new Error(d.error ?? 'อัปโหลดไม่สำเร็จ')
          })()
        }} />
      </label>
      {entries && entries.bills.length > 0 && (
        <div className="scroll"><table><tbody>
          {entries.bills.map((b) => b.status === 'draft' ? (
            <tr key={b.id}><td colSpan={4}>
              <form className="row" onSubmit={(e) => { const f = e; const n = b.lines.length + (extra[b.id] ?? 0); return run(() => call('PUT', `/api/bills/${b.id}`, { date: field(f, 'date').value, vendor: field(f, 'vendor').value, total: Number(field(f, 'total').value), hasReceipt: field(f, 'receipt').checked, lines: linesOf(f.currentTarget, n) }))(e) }}>
                <strong>ร่าง ยังไม่นับ</strong>
                {b.imageIds.map((i) => <a key={i} href={`/api/images/${i}`} target="_blank" rel="noreferrer">ดูรูป</a>)}
                <label>วันที่<input name="date" type="date" required defaultValue={b.date} /></label>
                <label>ร้านที่ซื้อ<input name="vendor" required defaultValue={b.vendor === '(รออ่าน)' ? '' : b.vendor} placeholder="รอ Claude อ่าน" list="vendor-list" /></label>
                <label>ยอดเงิน (บาท)<input name="total" type="number" inputMode="numeric" min={0} step={1} required defaultValue={b.vendor === '(รออ่าน)' ? '' : b.total} /></label>
                <label className="check"><input name="receipt" type="checkbox" defaultChecked={b.hasReceipt} />มีบิล</label>
                <div className="scroll" style={{ flexBasis: '100%' }}><table>
                  <thead><tr><th>รายการในบิล</th><th>รหัส</th><th className="r">จำนวน</th><th className="r">ทุน/ชิ้น</th></tr></thead>
                  <tbody>
                    {[...b.lines, ...Array.from({ length: extra[b.id] ?? 0 }, () => null)].map((l, i) => (
                      <tr key={i}>
                        <td><input name={`t${i}`} defaultValue={l?.rawText ?? ''} aria-label="รายการ" /></td>
                        <td><select name={`p${i}`} defaultValue={l?.product ?? ''} aria-label="รหัสสินค้า">
                          <option value="">ไม่นับสต็อก</option>
                          {codes.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
                        </select></td>
                        <td className="r"><input name={`q${i}`} type="number" inputMode="numeric" min={1} step={1} defaultValue={l?.qty ?? ''} aria-label="จำนวน" style={{ width: '5rem' }} /></td>
                        <td className="r"><input name={`u${i}`} type="number" inputMode="numeric" min={0} step={1} defaultValue={l?.unitCost ?? ''} aria-label="ทุนต่อชิ้น" style={{ width: '6rem' }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="note">ลบจำนวนออก = ไม่เอาบรรทัดนั้น · รายการรวม {baht(b.lines.reduce((t, l) => t + l.qty * l.unitCost, 0))} บาท (ตามที่ Claude อ่าน) · ทุนจะเติมให้สินค้าที่ยังไม่มีทุน</p></div>
                <button type="button" className="secondary" onClick={() => setExtra((x) => ({ ...x, [b.id]: (x[b.id] ?? 0) + 1 }))}>เพิ่มบรรทัด</button>
                <button>ยืนยัน</button>
                <button type="button" className="link" onClick={remove('บิล', `/api/bills/${b.id}`)}>ลบ</button>
              </form>
            </td></tr>
          ) : (
            <tr key={b.id}><td>{dayOf(b.date)}</td><td>{b.vendor}{!b.hasReceipt && ' (ไม่มีบิล)'}{b.imageIds.map((i) => <a key={i} href={`/api/images/${i}`} target="_blank" rel="noreferrer"> รูป</a>)}</td><td className="r num">{baht(b.total)}</td>
              <td className="r"><button className="link" onClick={remove('บิล', `/api/bills/${b.id}`)}>ลบ</button></td></tr>
          ))}
        </tbody></table></div>
      )}

      <h3>ค่าใช้จ่ายอื่น</h3>
      <form className="row" onSubmit={(e) => { const f = e; return run(() => call('POST', '/api/expenses', { date: field(f, 'date').value, amount: Number(field(f, 'amount').value), note: field(f, 'note').value, tag: field(f, 'tag').value }))(e) }}>
        <label>วันที่<input name="date" type="date" required defaultValue={defaultDate} /></label>
        <label>ยอดเงิน (บาท)<input name="amount" type="number" inputMode="numeric" min={0} step={1} required /></label>
        {tagSelect()}
        <label>รายการ<input name="note" /></label>
        <button>เพิ่ม</button>
      </form>
      {entries && entries.expenses.length > 0 && (
        <div className="scroll"><table><tbody>
          {entries.expenses.map((x) => editExp === x.id ? (
            <tr key={x.id}><td colSpan={5}>
              <form className="row" onSubmit={(e) => { const f = e; return run(async () => { await call('PATCH', `/api/expenses/${x.id}`, { date: field(f, 'date').value, amount: Number(field(f, 'amount').value), note: field(f, 'note').value, tag: field(f, 'tag').value }); setEditExp(null) })(e) }}>
                <label>วันที่<input name="date" type="date" required defaultValue={x.date} /></label>
                <label>ยอดเงิน (บาท)<input name="amount" type="number" inputMode="numeric" min={0} step={1} required defaultValue={x.amount} /></label>
                {tagSelect(x.tag)}
                <label>รายการ<input name="note" defaultValue={x.note ?? ''} /></label>
                <button>บันทึก</button>
                <button type="button" className="secondary" onClick={() => setEditExp(null)}>ยกเลิก</button>
              </form>
            </td></tr>
          ) : (
            <tr key={x.id}><td>{x.date ? dayOf(x.date) : '-'}</td><td>{x.tag ?? '-'}</td><td>{x.note ?? '-'}</td><td className="r num">{baht(x.amount)}</td>
              <td className="r"><button className="link" onClick={() => setEditExp(x.id)}>แก้</button><button className="link" onClick={remove('รายการ', `/api/expenses/${x.id}`)}>ลบ</button></td></tr>
          ))}
        </tbody></table></div>
      )}
      <p className="note">ค่าเช่าและค่าจ้างคิดให้อัตโนมัติ ไม่ต้องกรอก</p>
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </div>
  )
}

async function exportCsv(data: MonthPnl, summary: [string, number, boolean?][]) {
  const e = await call<Entries>('GET', `/api/months/${data.month}/entries`)
  const rows: Cell[][] = [
    [`สรุปกำไร/ขาดทุน ${data.month}`],
    ...summary.map(([t, n]) => [t, n]),
    [],
    ['วันที่', 'ยอดขาย', 'ยอดขาย - ค่าจ้าง', 'ติดลบ'],
    ...data.daily.rows.map((r) => [r.date, r.sales, r.margin, r.negative ? 'ติดลบ' : '']),
    [],
    ['วันที่บิล', 'ร้านที่ซื้อ', 'ยอดเงิน', 'มีบิล'],
    ...e.bills.filter((b) => b.status !== 'draft').map((b) => [b.date, b.vendor, b.total, b.hasReceipt ? 'มี' : 'ไม่มี']),
    [],
    ['วันที่', 'หมวด', 'ค่าใช้จ่ายอื่น', 'ยอดเงิน'],
    ...e.expenses.map((x) => [x.date, x.tag, x.note, x.amount]),
  ]
  download(`souvenir-keeps-${data.month}.csv`, toCsv(rows))
}

function MonthReport({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const [data, setData] = useState<(MonthPnl & { closed: boolean }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    setError(null)
    fetch(`/api/months/${month}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError(((await r.json()) as { error: string }).error)))
      .catch((e) => setError(String(e)))
  }, [month, version])

  useEffect(() => setData(null), [month])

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

  const toggleClose = (path: string, body?: unknown) =>
    call('POST', path, body).then(() => setVersion((v) => v + 1), (e) => setError(e instanceof Error ? e.message : String(e)))

  return (
      <>
        <Sea eyebrow={`รายงานเดือน${data?.closed ? ' · ปิดเดือนแล้ว' : ''}`} title={label} kpiLabel="ผลเดือนนี้"
          kpi={data ? (data.profit < 0 ? `ขาดทุน ${baht(-data.profit)}` : `กำไร ${baht(data.profit)}`) : undefined} loss={!!data && data.profit < 0}>
          <div className="sea-nav">
            <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="เดือนก่อน"><Icon name="left" /></button>
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="เลือกเดือน" />
            <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="เดือนถัดไป"><Icon name="right" /></button>
            {data && <button onClick={() => print()}>PDF / พิมพ์</button>}
            {data && <button onClick={() => exportCsv(data, summary)}>Excel (CSV)</button>}
            {data && (data.closed
              ? <button onClick={() => { const reason = prompt('เหตุผลที่เปิดเดือนเพื่อแก้'); if (reason) toggleClose(`/api/months/${month}/reopen`, { reason }) }}>เปิดเดือนเพื่อแก้</button>
              : <button className="solid" onClick={() => confirm(`ปิดเดือน ${label}? หลังปิดจะแก้ยอดเดือนนี้ไม่ได้จนกว่าจะเปิดใหม่`) && toggleClose(`/api/months/${month}/close`)}>ปิดเดือน</button>)}
          </div>
        </Sea>

        {error && <p role="alert" className="alert">{error}</p>}
        {!data && !error && <p className="sub">กำลังโหลด...</p>}

        {data && (
          <>
            <div className="cols">
              <div className="card">
                <h2>มาจากไหน</h2>
                <table><tbody>
                  {summary.map(([text, n, bold]) => (
                    <tr key={text} className={bold ? 'total' : ''}><td>{text}</td><td className={`r num ${n < 0 ? 'neg' : ''}`}>{baht(n)}</td></tr>
                  ))}
                </tbody></table>
              </div>
              <div className="card tip"><Icon name="info" /><div>ถ้าไม่นับค่าซื้อสินค้า เดือนนี้{data.beforePurchases < 0 ? 'ขาดทุน' : 'เหลือ'} <b>{baht(Math.abs(data.beforePurchases))}</b> บาท ค่าซื้อสินค้านับตามเดือนที่จ่ายเงิน เดือนที่ซื้อของมาตุนเยอะจะดูกำไรน้อยกว่าความจริง</div></div>
            </div>

            <details className="card">
              <summary>ยอดขายรายวัน · {data.daily.openDays} วัน{data.daily.negativeDays ? ` · ติดลบ ${data.daily.negativeDays} วัน รวม ${baht(data.daily.negativeSum)} บาท` : ''}</summary>
              {data.daily.rows.length === 0 ? (
                <p className="sub">ยังไม่มีวันที่ยืนยันในเดือนนี้</p>
              ) : (
                <div className="scroll"><table>
                  <thead><tr><th>วันที่</th><th className="r">ยอดขาย</th><th className="r">ยอดขาย - ค่าจ้าง</th><th /></tr></thead>
                  <tbody>
                    {data.daily.rows.map((r) => (
                      <tr key={r.date}>
                        <td>{Number(r.date.slice(8))}</td>
                        <td className="r num">{baht(r.sales)}</td>
                        <td className={`r num ${r.negative ? 'neg' : 'pos'}`}>{signed(r.margin)}{r.negative && ' ติดลบ'}</td>
                        <td className="r"><button className="link" onClick={async () => { if (confirm(`ลบยอดวันที่ ${dayOf(r.date)}?`)) { await call('DELETE', `/api/days/${r.date}`); setVersion((v) => v + 1) } }}>ลบ</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              <p className="note">วันที่ไม่มีรายงาน = ร้านปิด ไม่คิดค่าจ้าง</p>
            </details>
          </>
        )}
        {(data || error) && !data?.closed && <EntryForms month={month} version={version} onChange={() => setVersion((v) => v + 1)} />}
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
  // The running month is not over yet, so totals and "best month" only use finished months
  const done = months.filter((m) => m.month < thisMonth())
  const total = done.reduce((s, m) => s + m.profit, 0)
  const best = done.reduce<MonthSummary | null>((b, m) => (!b || m.profit > b.profit ? m : b), null)

  return (
    <>
      <h2 className="section">ภาพรวมทุกเดือน</h2>
      <div className="grid">
        <div className="card kpi"><p>{total < 0 ? 'ขาดทุนรวม' : 'กำไรรวม'} {done.length} เดือนที่จบแล้ว</p><div className="big">{done.length ? signed(total) : '-'}</div></div>
        {done.length > 1 && <div className="card kpi"><p>{best && best.profit < 0 ? 'เดือนที่ขาดทุนน้อยสุด' : 'เดือนที่กำไรสูงสุด'}</p><div className="big">{best ? monthName(best.month) : '-'}</div><p>{best ? signed(best.profit) : ''}</p></div>}
        <div className="card kpi"><p>ยอดขายเฉลี่ยต่อเดือน</p><div className="big">{done.length ? baht(Math.round(done.reduce((s, m) => s + m.sales, 0) / done.length)) : '-'}</div></div>
      </div>
      <div className="card">
        <h2>กำไร/ขาดทุนรายเดือน (บาท)</h2>
        <div className="bars">
          {months.map((m) => (
            <a key={m.month} className="bar" href={`#/month/${m.month}`} aria-label={`${monthName(m.month)} ${signed(m.profit)} บาท เปิดรายงาน`}>
              <span>{monthName(m.month)}{m.month === thisMonth() && '*'}</span>
              <i className={m.profit < 0 ? 'loss' : ''} style={{ width: `${(Math.abs(m.profit) / max) * 100}%` }} />
              <span className={`num ${m.profit < 0 ? 'neg' : ''}`}>{signed(m.profit)}</span>
            </a>
          ))}
        </div>
        <p className="note">กดที่แท่งเพื่อดูรายงานของเดือนนั้น · สีส้ม = ขาดทุน · * = เดือนนี้ ยังไม่จบเดือน</p>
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

const PAGES = [
  { hash: '#/', label: 'หน้าแรก', icon: 'home', match: (h: string) => h === '' || h === '#/' || h === '#/review' },
  { hash: '#/month', label: 'รายงานเดือน', icon: 'chart', match: (h: string) => h.startsWith('#/month') },
  { hash: '#/products', label: 'สินค้า', icon: 'box', match: (h: string) => h === '#/products' || h === '#/stock' },
  { hash: '#/settings', label: 'ตั้งค่า', icon: 'sliders', match: (h: string) => h === '#/settings' },
] as const

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const set = (d: boolean) => {
    document.documentElement.classList.toggle('dark', d)
    localStorage.setItem('theme', d ? 'dark' : 'light')
    setDark(d)
  }
  return [dark, set] as const
}

export function App() {
  const hash = useHash()
  const [dark, setDark] = useTheme()
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    fetch('/api/review').then(async (r) => r.ok && setWaiting(((await r.json()) as unknown[]).length)).catch(() => {})
  }, [hash])
  const month = /^#\/month\/(\d{4}-\d{2})$/.exec(hash)?.[1]
  const page = PAGES.find((p) => p.match(hash))?.hash ?? '#/'
  return (
    <div className="app">
      <aside>
        <div className="brand"><b>Souvenir Keeps</b><span>หลังร้าน · ยาง ภูเก็ต</span></div>
        <nav aria-label="เมนูหลัก">
          {PAGES.map((p) => {
            const on = p.hash === page
            return (
              <a key={p.hash} href={p.hash === '#/month' ? `#/month/${month ?? thisMonth()}` : p.hash} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
                <Icon name={p.icon} />{p.label}
                {p.hash === '#/' && waiting > 0 && <span className="count" aria-label={`${waiting} วันรอตรวจ`}>{waiting}</span>}
              </a>
            )
          })}
        </nav>
        <div className="theme" role="group" aria-label="โหมดสี">
          <button aria-pressed={!dark} onClick={() => setDark(false)}><Icon name="sun" />สว่าง</button>
          <button aria-pressed={dark} onClick={() => setDark(true)}><Icon name="moon" />มืด</button>
        </div>
      </aside>
      <main>
        {page === '#/month' && <MonthReport month={month ?? thisMonth()} setMonth={(m) => (location.hash = `#/month/${m}`)} />}
        {hash === '#/review' && <Review />}
        {hash === '#/products' && <Products />}
        {hash === '#/stock' && <Stock />}
        {page === '#/settings' && <Settings />}
        {page === '#/' && hash !== '#/review' && <Today><Overview /></Today>}
      </main>
    </div>
  )
}
