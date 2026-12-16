export const CATEGORY_CODES = ['AN', 'AS', 'BU', 'BR', 'DR', 'EL', 'FA', 'FG', 'GN', 'MG', 'NE', 'TY', 'TK', 'WD'] as const

const CODE_RE = /^([A-Z]{2})-(\d{3})$/
/** The owner can add categories, so any two capital letters is a valid category code. */
export const CATEGORY_RE = /^[A-Z]{2}$/

export function isValidCode(code: string): boolean {
  const m = CODE_RE.exec(code)
  return m !== null && (CATEGORY_CODES as readonly string[]).includes(m[1]!)
}

/** Next free code in a category: highest number used so far (retired codes included) plus one. Codes are never reused. */
export function nextCode(category: string, existing: string[]): string {
  if (!CATEGORY_RE.test(category)) throw new Error(`Bad category code ${category}`)
  const max = existing.reduce((hi, code) => {
    const m = CODE_RE.exec(code)
    return m && m[1] === category ? Math.max(hi, Number(m[2])) : hi
  }, 0)
  if (max >= 999) throw new Error(`Category ${category} is full`)
  return `${category}-${String(max + 1).padStart(3, '0')}`
}
