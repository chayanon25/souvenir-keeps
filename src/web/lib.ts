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

/** Shrinks a photo so its long side is at most 2000px (JPEG), before upload. Smaller photos go as they are. */
export async function shrinkPhoto(file: File, max = 2000): Promise<Blob> {
  const img = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(img.width, img.height))
  if (scale === 1) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('ย่อรูปไม่สำเร็จ'))), 'image/jpeg', 0.85))
}
