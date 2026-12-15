/** Rows of the first markdown table after a heading that starts with `heading`. Header row first. */
export function tableAfterHeading(markdown: string, heading: string): string[][] | null {
  const lines = markdown.split('\n')
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').startsWith(heading))
  if (start === -1) return null
  const rows: string[][] = []
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (/^#{1,6}\s/.test(line)) break
    if (!line.startsWith('|')) {
      if (rows.length > 0) break
      continue
    }
    if (/^\|[\s:|-]+\|$/.test(line)) continue // separator row
    rows.push(line.slice(1, -1).split('|').map((c) => c.trim()))
  }
  return rows.length > 0 ? rows : null
}

export function stripBold(cell: string): string {
  return cell.replace(/\*\*/g, '').trim()
}

/** "3,040" -> 3040, "-" or "" -> null */
export function parseBaht(cell: string): number | null {
  const s = stripBold(cell).replace(/,/g, '')
  if (s === '' || s === '-') return null
  if (!/^[+-]?\d+$/.test(s)) throw new Error(`Not a baht amount: "${cell}"`)
  return Number(s)
}
