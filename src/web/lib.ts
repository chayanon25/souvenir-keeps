export const baht = (n: number) => (n + 0).toLocaleString('th-TH') // + 0 turns -0 into 0
export const signed = (n: number) => (n > 0 ? '+' : '') + baht(n)

export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw new Error(data.error ?? 'บันทึกไม่สำเร็จ')
  return data
}

/** Number input value: empty means "not known yet" (null). */
export const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v))
