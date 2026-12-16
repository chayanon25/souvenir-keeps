import { and, eq, inArray, lt, notInArray } from 'drizzle-orm'
import { parseAiReport, toSaleLines } from '../domain/aiRead'
import type { Db } from './db/client'
import type { Env } from './http'
import { dailyReports, images, products, reportMessages, saleLines, staff } from './db/schema'
import { IMPORT_NOTE, WEB_NOTE } from './import/toSql'

export type CatalogEntry = { code: string; name: string; aliases: string[]; price: number | null }
export type ReadInput = { photos: { bytes: ArrayBuffer; contentType: string }[]; texts: string[]; catalog: CatalogEntry[]; date: string }

/** One AI that reads a day's notebook photos. Swap Gemini for Claude by passing a different one. */
export interface SalesReader {
  name: string
  read(input: ReadInput): Promise<unknown>
}

export function prompt(input: Omit<ReadInput, 'photos'>): string {
  return [
    `คุณอ่านรูปสมุดจดยอดขายของร้านของฝากในภูเก็ต วันทำการ ${input.date}`,
    'แต่ละบรรทัดในสมุดคือสินค้าที่ขาย: ชื่อที่พนักงานเขียน จำนวน และราคาที่ขายจริง (ราคาในสมุดคือยอดจริง แม้ต่างจากราคาตั้ง)',
    'พนักงานเป็นคนพม่า ส่วนใหญ่เขียนชื่อสินค้าเป็นภาษาพม่า (อาจปนไทยหรืออังกฤษ) ตัวเลขอาจเป็นเลขพม่า ၀-၉ ให้แปลงเป็นเลขอารบิก raw_text ให้คัดตามที่เขียนจริง raw_text_th ให้แปลชื่อสินค้าเป็นภาษาไทยสั้นๆ ใช้ความหมายของคำพม่าจับคู่กับสินค้า',
    'ตัวย่อท้ายบรรทัด: ส = เงินสด (cash), อ = โอน (transfer), บ = บัตร (card) ไม่เขียน = เงินสด',
    'ท้ายหน้ามักมี ยอดรวม, ค่าจ้าง และยอดสุทธิ ให้ใส่ใน written_total, written_wage, written_net ถ้าไม่มีให้ใส่ null',
    'จับคู่แต่ละบรรทัดกับรหัสสินค้าจากรายการด้านล่าง ใส่ product_code และ confidence 0-1 ตามความมั่นใจจริง',
    'พนักงานอาจเขียนรหัสสินค้าแทนชื่อ (เช่น BR-001 หรือ BR1) ถ้ารหัสที่เขียนมีในรายการให้ใช้เป็น product_code ถ้าไม่มีในรายการหรือราคาต่างจากราคาตั้งมาก ให้ลด confidence',
    'ถ้าไม่แน่ใจ ให้ใส่ตัวเลือกที่เป็นไปได้ไม่เกิน 3 รหัสใน candidates และลด confidence ห้ามเดา ถ้าไม่มีรหัสที่ตรงให้ product_code เป็น null',
    'รูปสินค้าที่แนบมา (ถ้ามี) ใช้เช็กจำนวนชิ้นและหมวดเท่านั้น ไม่ใช่รายการขาย',
    input.texts.length ? `ข้อความที่พนักงานพิมพ์มา:\n${input.texts.join('\n')}` : '',
    'รายการสินค้า (รหัส | ชื่อ | ชื่อเล่น | ราคา):',
    ...input.catalog.map((p) => `${p.code} | ${p.name} | ${p.aliases.join(', ')} | ${p.price ?? '-'}`),
    'ตอบเป็น JSON เท่านั้น: {"business_date": "YYYY-MM-DD"|null, "written_total": int|null, "written_wage": int|null, "written_net": int|null, "lines": [{"raw_text": str, "raw_text_th": str, "qty": int, "unit_price": int, "payment_method": "cash"|"transfer"|"card", "product_code": str|null, "confidence": number, "candidates": [str]}]}',
  ]
    .filter(Boolean)
    .join('\n')
}

const base64 = (buf: ArrayBuffer) => {
  let s = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-flash-latest']

export function geminiReader(apiKey: string, model: string): SalesReader {
  return {
    name: `gemini:${model}`,
    async read(input) {
      const body = JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt(input) }, ...input.photos.map((p) => ({ inline_data: { mime_type: p.contentType, data: base64(p.bytes) } }))] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0, thinkingConfig: { thinkingLevel: 'low' } },
      })
      // Google's models are sometimes busy (503) or take over 100s (524); fall through to the next model instead of failing the day
      let r: Response | null = null
      let last = ''
      for (const m of [model, ...FALLBACK_MODELS.filter((f) => f !== model)]) {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: AbortSignal.timeout(90_000),
        }).catch(() => null)
        if (r?.ok) break
        last = r ? `${m} ${r.status} ${(await r.text()).slice(0, 200)}` : `${m} timeout`
        if (r && r.status !== 503 && r.status !== 524 && r.status !== 429) break // a real error (bad key, bad request) fails the same on every model
      }
      if (!r?.ok) throw new Error(`Gemini ${last}`)
      const out = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
      const text = out.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) throw new Error('Gemini returned no text')
      return JSON.parse(text)
    },
  }
}

/**
 * Reads one day's photos and texts from approved staff and puts the result in "pending review".
 * Every read replaces the day's AI lines (new photos can change the whole page); totals typed in by the owner are never touched.
 */
export async function readReport(deps: { db: Db; images: R2Bucket; reader: SalesReader }, reportId: number): Promise<'pending_review' | 'parse_failed' | 'skipped'> {
  const { db } = deps
  const [report] = await db.select().from(dailyReports).where(eq(dailyReports.id, reportId))
  if (!report || report.status === 'confirmed' || report.status === 'closed') return 'skipped'

  const msgs = await db
    .select({ type: reportMessages.type, text: reportMessages.text, path: images.storagePath })
    .from(reportMessages)
    .innerJoin(staff, and(eq(staff.lineUserId, reportMessages.sender), eq(staff.active, true)))
    .leftJoin(images, eq(images.id, reportMessages.imageId))
    .where(eq(reportMessages.report, reportId))
    .orderBy(reportMessages.receivedAt)
  if (msgs.length === 0) return 'skipped'

  const attempts = report.parseAttempts + 1
  // Count the try before calling the AI: a read cut off by the runtime never reaches the catch below
  await db.update(dailyReports).set({ parseAttempts: attempts }).where(eq(dailyReports.id, reportId))
  try {
    const photos = await Promise.all(
      msgs.filter((m) => m.path).map(async (m) => {
        const obj = await deps.images.get(m.path!)
        if (!obj) throw new Error(`missing image ${m.path}`)
        return { bytes: await obj.arrayBuffer(), contentType: obj.httpMetadata?.contentType ?? 'image/jpeg' }
      }),
    )
    const catalog = await db.select({ id: products.id, code: products.code, name: products.name, aliases: products.aliases, price: products.price }).from(products).where(eq(products.active, true))
    const parsed = parseAiReport(await deps.reader.read({ photos, texts: msgs.flatMap((m) => (m.text ? [m.text] : [])), catalog, date: report.businessDate }))
    // shortcut: the date written in the notebook is not used to move the report; owner re-files in review if it differs. Upgrade if staff often send old pages.
    const rows = toSaleLines(parsed, catalog).map((l) => ({ ...l, report: reportId }))
    await db.batch([
      db.delete(saleLines).where(and(eq(saleLines.report, reportId), notInArray(saleLines.rawText, [WEB_NOTE, IMPORT_NOTE]))),
      ...rows.map((r) => db.insert(saleLines).values(r)), // one statement per line: D1 caps bound values at 100 per statement
      db.update(dailyReports).set({ status: 'pending_review', parseAttempts: attempts, writtenTotal: parsed.writtenTotal, writtenWage: parsed.writtenWage, writtenNet: parsed.writtenNet }).where(eq(dailyReports.id, reportId)),
    ])
    return 'pending_review'
  } catch (err) {
    console.error(`read report ${reportId} failed`, err)
    await db.update(dailyReports).set({ status: 'parse_failed' }).where(eq(dailyReports.id, reportId)) // attempt already counted before the call
    return 'parse_failed'
  }
}

export function readerFor(env: Env): SalesReader | null {
  return env.GEMINI_API_KEY ? geminiReader(env.GEMINI_API_KEY, env.GEMINI_MODEL ?? 'gemini-3.8-flash') : null
}

const MAX_ATTEMPTS = 3

/** Cron: reads days that never got read or failed, until each has had MAX_ATTEMPTS tries. Returns how many it tried. */
export async function retryReads(deps: { db: Db; images: R2Bucket; reader: SalesReader }): Promise<number> {
  const due = await deps.db
    .select({ id: dailyReports.id })
    .from(dailyReports)
    .where(and(inArray(dailyReports.status, ['received', 'parse_failed']), lt(dailyReports.parseAttempts, MAX_ATTEMPTS)))
  for (const r of due) await readReport(deps, r.id) // one at a time: stays under the AI's rate limit
  return due.length
}
