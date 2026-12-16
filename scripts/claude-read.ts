/**
 * Lets Claude (on the owner's Mac) read the sales photos staff sent on LINE, instead of a paid AI.
 *   pnpm read:pending <dir>        download every waiting day's photos + a prompt into <dir>/<report id>/
 *   pnpm read:save <id> <json>     check Claude's JSON reply and file it for review on the website
 *   pnpm read:save-bill <id> <json> fill a bill photo draft with what Claude read ({bill_date, vendor, total, has_receipt})
 * Uses the remote D1/R2 through wrangler, so the owner must be logged in (wrangler login).
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prompt } from '../src/worker/ai'
import { parseAiReport, toSaleLines } from '../src/domain/aiRead'
import { BILL_UNREAD, billReadToSql, readToSql } from '../src/worker/import/toSql'

const wrangler = (args: string[]) => execFileSync('pnpm', ['exec', 'wrangler', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
const query = <T>(sql: string): T[] => JSON.parse(wrangler(['d1', 'execute', 'souvenir-keeps', '--remote', '--json', '--command', sql]))[0].results

const catalog = () =>
  query<{ id: number; code: string; name: string; aliases: string; price: number | null }>('SELECT id, code, name, aliases, price FROM products WHERE active = 1').map((p) => ({ ...p, aliases: JSON.parse(p.aliases) as string[] }))

function pending(dir: string) {
  pendingBills(dir)
  const days = query<{ id: number; business_date: string }>("SELECT id, business_date FROM daily_reports WHERE status IN ('received', 'parse_failed') ORDER BY business_date")
  if (!days.length) return console.log('ไม่มีวันที่รออ่าน')
  const cat = catalog()
  for (const d of days) {
    const out = join(dir, String(d.id))
    mkdirSync(out, { recursive: true })
    // Only approved staff count, same as the Worker's reader
    const msgs = query<{ text: string | null; path: string | null }>(
      `SELECT m.text, i.storage_path AS path FROM report_messages m JOIN staff s ON s.line_user_id = m.sender AND s.active = 1 LEFT JOIN images i ON i.id = m.image_id WHERE m.report = ${Number(d.id)} ORDER BY m.received_at`,
    )
    const photos = msgs.flatMap((m, i) => (m.path ? [join(out, `photo-${i + 1}.jpg`)] : []))
    msgs.filter((m) => m.path).forEach((m, i) => wrangler(['r2', 'object', 'get', `souvenir-keeps-images/${m.path}`, '--remote', '--file', photos[i]!]))
    writeFileSync(join(out, 'prompt.txt'), prompt({ date: d.business_date, texts: msgs.flatMap((m) => (m.text ? [m.text] : [])), catalog: cat }))
    console.log(`report ${d.id} (${d.business_date}): ${photos.length} รูป -> ${out}`)
  }
}

const BILL_PROMPT = [
  'คุณอ่านรูปบิลซื้อสินค้าเข้าร้านของฝาก (ใบเสร็จร้านส่ง หรือบิลเขียนมือ)',
  'ตอบเป็น JSON เท่านั้น: {"bill_date": "YYYY-MM-DD", "vendor": str, "total": int, "has_receipt": bool, "lines": [{"text": str, "code": str|null, "qty": int, "unit_cost": int}]}',
  'bill_date: วันที่ในบิล ถ้าเป็นปี พ.ศ. ให้ลบ 543 ถ้าไม่มีวันที่ให้ใช้วันที่อัปโหลดในชื่อโฟลเดอร์',
  'vendor: ชื่อร้านตามที่เขียนในบิล อ่านไม่ออกให้ใส่ "(อ่านไม่ออก)"',
  'total: ยอดรวมทั้งบิลเป็นบาทเต็ม บวกรายการเทียบกับยอดรวมในบิล ถ้าไม่ตรงให้ใช้ยอดรวมที่เขียนในบิลและบอกเจ้าของ',
  'has_receipt: true ถ้าเป็นบิล/ใบเสร็จจริง false ถ้าเป็นโน้ตที่เจ้าของจดเอง',
  'lines: ทุกรายการในบิล text ตามที่เขียน qty จำนวนชิ้น unit_cost ราคาต่อชิ้น (ถ้าบิลเขียนราคารวมของรายการ ให้หารด้วยจำนวน ปัดเป็นบาท)',
  'code: รหัสสินค้าจากรายการท้ายนี้ ใส่เฉพาะที่มั่นใจ ไม่แน่ใจใส่ null เจ้าของจะเลือกเองตอนยืนยัน',
  'ถ้าหน่วยในบิลเป็นโหล/แพ็ค ให้แปลงเป็นชิ้นถ้าบิลบอกจำนวนต่อหน่วย ถ้าไม่บอกให้ใส่ตามบิลและเขียนหน่วยไว้ใน text',
].join('\n')

function pendingBills(dir: string) {
  const bills = query<{ id: number; bill_date: string; path: string }>(
    `SELECT b.id, b.bill_date, i.storage_path AS path FROM purchase_bills b JOIN images i ON i.bill_id = b.id WHERE b.status = 'draft' AND b.vendor = '${BILL_UNREAD}' ORDER BY b.id`,
  )
  const cat = bills.length ? catalog() : []
  for (const b of bills) {
    const out = join(dir, `bill-${b.id}`)
    mkdirSync(out, { recursive: true })
    wrangler(['r2', 'object', 'get', `souvenir-keeps-images/${b.path}`, '--remote', '--file', join(out, 'photo-1.jpg')])
    writeFileSync(join(out, 'prompt.txt'), `${BILL_PROMPT}\nอัปโหลดวันที่ ${b.bill_date}\n\nรายการสินค้า (รหัส ชื่อ ราคาขาย):\n${cat.map((p) => `${p.code} ${p.name} ${p.price ?? '-'}`).join('\n')}`)
    console.log(`bill ${b.id} (อัปโหลด ${b.bill_date}): -> ${out}`)
  }
  if (!bills.length) console.log('ไม่มีบิลที่รออ่าน')
}

function saveBill(id: number, file: string) {
  if (!Number.isInteger(id)) throw new Error('bill id ต้องเป็นตัวเลข')
  const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  const date = String(j.bill_date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error(`bill_date ไม่ถูกต้อง: ${date}`)
  if (typeof j.vendor !== 'string' || !j.vendor.trim()) throw new Error('ไม่มี vendor')
  if (!Number.isInteger(j.total) || (j.total as number) < 0) throw new Error('total ต้องเป็นจำนวนเต็มบาท')
  const raw = Array.isArray(j.lines) ? (j.lines as Record<string, unknown>[]) : []
  const lines = raw.map((l, i) => {
    if (typeof l.text !== 'string' || !Number.isInteger(l.qty) || (l.qty as number) <= 0 || !Number.isInteger(l.unit_cost) || (l.unit_cost as number) < 0) throw new Error(`lines[${i}] ไม่ถูกต้อง`)
    return { text: l.text, code: typeof l.code === 'string' ? l.code : null, qty: l.qty as number, unitCost: l.unit_cost as number }
  })
  const sum = lines.reduce((s, l) => s + l.qty * l.unitCost, 0)
  if (lines.length && sum !== j.total) console.log(`bill ${id}: รายการรวม ${sum} ไม่ตรงยอดบิล ${j.total} (เจ้าของตรวจตอนยืนยัน)`)
  const sqlFile = `${file}.sql`
  writeFileSync(sqlFile, billReadToSql(id, { billDate: date, vendor: j.vendor.trim(), total: j.total as number, hasReceipt: j.has_receipt !== false, lines }))
  wrangler(['d1', 'execute', 'souvenir-keeps', '--remote', '--file', sqlFile])
  const [b] = query<{ vendor: string; total: number; status: string }>(`SELECT vendor, total, status FROM purchase_bills WHERE id = ${id}`)
  console.log(`bill ${id}: ${b?.vendor} ${b?.total} บาท, สถานะ ${b?.status} (รอเจ้าของยืนยันในเว็บ)`)
}

function save(id: number, file: string) {
  if (!Number.isInteger(id)) throw new Error('report id ต้องเป็นตัวเลข')
  const parsed = parseAiReport(JSON.parse(readFileSync(file, 'utf8')))
  const sqlFile = `${file}.sql`
  writeFileSync(sqlFile, readToSql(id, parsed, toSaleLines(parsed, catalog())))
  wrangler(['d1', 'execute', 'souvenir-keeps', '--remote', '--file', sqlFile])
  const [r] = query<{ status: string }>(`SELECT status FROM daily_reports WHERE id = ${id}`)
  console.log(`report ${id}: ${parsed.lines.length} บรรทัด รวม ${parsed.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0)} บาท, สถานะ ${r?.status}`)
}

const [cmd, a, b] = process.argv.slice(2)
if (cmd === 'pending' && a) pending(a)
else if (cmd === 'save' && a && b) save(Number(a), b)
else if (cmd === 'save-bill' && a && b) saveBill(Number(a), b)
else console.log('ใช้: claude-read.ts pending <dir> | save <report id> <reply.json> | save-bill <bill id> <reply.json>')
