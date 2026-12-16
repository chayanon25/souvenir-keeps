/** Minimal RFC 4180 CSV reader: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''))
  if (!header) return []
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}

const orNull = (s: string | undefined) => (s ? s : null)

export interface ImportProduct {
  code: string
  category: string
  nameTh: string
  nameEn: string
  price: number | null
  supplierCode: string | null
  oldCodes: string | null
  active: boolean
  note: string | null
  /** Burmese name staff know it by (column name_my), kept as an alias */
  aliases: string[]
}

export function parseProductsCsv(csv: string): ImportProduct[] {
  return parseCsv(csv).map((r) => ({
    code: r.code!,
    category: r.code!.slice(0, 2),
    nameTh: r.name_th!,
    nameEn: r.name_en ?? '',
    price: r.price ? Number(r.price) : null,
    supplierCode: r.supplier_code && !r.supplier_code.includes('?') ? r.supplier_code : null,
    oldCodes: orNull(r.old_codes_2568),
    active: r.active === 'Y',
    note: orNull(r.note),
    aliases: r.name_my ? [r.name_my] : [],
  }))
}

export interface ImportSupplier {
  code: string
  name: string
  type: 'wholesale' | 'self_made'
  hasBill: boolean
  note: string | null
}

export function parseSuppliersCsv(csv: string): ImportSupplier[] {
  return parseCsv(csv).map((r) => ({
    code: r.supplier_code!,
    name: r.name!,
    type: r.type === 'self_made' ? 'self_made' : 'wholesale',
    hasBill: r.has_bill === 'Y',
    note: orNull(r.note),
  }))
}
