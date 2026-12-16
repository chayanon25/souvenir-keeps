/**
 * Lets Claude (on the owner's Mac) read the sales photos staff sent on LINE, instead of a paid AI.
 *   pnpm read:pending <dir>        download every waiting day's photos + a prompt into <dir>/<report id>/
 *   pnpm read:save <id> <json>     check Claude's JSON reply and file it for review on the website
 * Uses the remote D1/R2 through wrangler, so the owner must be logged in (wrangler login).
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prompt } from '../src/worker/ai'
import { parseAiReport, toSaleLines } from '../src/domain/aiRead'
import { readToSql } from '../src/worker/import/toSql'

const wrangler = (args: string[]) => execFileSync('pnpm', ['exec', 'wrangler', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
const query = <T>(sql: string): T[] => JSON.parse(wrangler(['d1', 'execute', 'souvenir-keeps', '--remote', '--json', '--command', sql]))[0].results

const catalog = () =>
  query<{ id: number; code: string; name: string; aliases: string; price: number | null }>('SELECT id, code, name, aliases, price FROM products WHERE active = 1').map((p) => ({ ...p, aliases: JSON.parse(p.aliases) as string[] }))

function pending(dir: string) {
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
else console.log('ใช้: claude-read.ts pending <dir> | save <report id> <reply.json>')
