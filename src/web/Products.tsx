import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { missingFields } from '@/domain/product'
import { nextCode } from '@/domain/codes'
import { baht, call, numOrNull, shrinkPhoto } from './lib'
import { Icon, Sea, ShopTabs } from './Sea'
import { Confirm, fail, type Ask } from './Confirm'

type Product = {
  id: number; code: string; category: string; name: string; nameEn: string | null; aliases: string[]
  price: number | null; unitCost: number | null; supplier: string | null; active: boolean; note: string | null
}
type Data = { products: Product[]; categories: { code: string; name: string }[]; suppliers: Supplier[]; photos: { id: number; productId: number }[] }
type Supplier = { code: string; name: string; type: 'wholesale' | 'self_made'; hasBill: boolean; note: string | null }
type StockRow = { product: number; sold30: number; onHand: number | null }

const MISSING_LABEL = { price: 'ราคา', unitCost: 'ทุน', supplier: 'แหล่งซื้อ' } as const
const STATUS = { all: 'ทุกสถานะ', nophoto: 'ยังไม่มีรูป', incomplete: 'ข้อมูลยังไม่ครบ', inactive: 'เลิกขายแล้ว' } as const
type Status = keyof typeof STATUS
const IMG = 'image/jpeg,image/png,image/webp'


/** Shrink then upload one photo to a product; throws the API's message on failure. */
async function uploadPhoto(productId: number, file: File) {
  const photo = await shrinkPhoto(file)
  const r = await fetch(`/api/products/${productId}/photos`, { method: 'POST', headers: { 'content-type': photo.type }, body: photo })
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'อัปโหลดไม่สำเร็จ')
}

/** Two buttons: open the phone camera, or pick (several) from the album. Desktop shows a file picker for both. */
function PhotoPicker({ disabled, onPick }: { disabled?: boolean; onPick: (files: File[]) => void }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; if (files.length) onPick(files) }
  return (
    <span className="picker">
      <label className={`pick-btn${disabled ? ' off' : ''}`}><Icon name="camera" />ถ่ายรูป<input type="file" accept={IMG} capture="environment" disabled={disabled} onChange={pick} /></label>
      <label className={`pick-btn alt${disabled ? ' off' : ''}`}>เลือกจากอัลบั้ม<input type="file" accept={IMG} multiple disabled={disabled} onChange={pick} /></label>
    </span>
  )
}
const field = (f: HTMLFormElement, name: string) => f.elements.namedItem(name) as HTMLInputElement

/** Product list: add with only category + name, fill the rest later, filter what is still missing. */
export function Products() {
  const [data, setData] = useState<Data | null>(null)
  const [stock, setStock] = useState<Map<number, StockRow>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState<Status>('all')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const [gallery, setGallery] = useState(false)
  const [menuId, setMenuId] = useState<number | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [newPhotos, setNewPhotos] = useState<File[]>([])
  const [adding, setAdding] = useState(false)

  // Any click or Esc outside the open row menu closes it
  useEffect(() => {
    if (menuId === null) return
    const close = (e: Event) => { if (!(e instanceof KeyboardEvent) || e.key === 'Escape') setMenuId(null) }
    addEventListener('click', close)
    addEventListener('keydown', close)
    return () => { removeEventListener('click', close); removeEventListener('keydown', close) }
  }, [menuId])

  useEffect(() => {
    fetch('/api/products').then(async (r) => (r.ok ? setData(await r.json()) : setError('โหลดรายการสินค้าไม่สำเร็จ'))).catch(() => setError('โหลดรายการสินค้าไม่สำเร็จ'))
    // Stock figures are extra: the list still works if they fail to load
    fetch('/api/stock').then(async (r) => r.ok && setStock(new Map(((await r.json()) as { rows: StockRow[] }).rows.map((x) => [x.product, x])))).catch(() => {})
  }, [version])

  if (!data) return error ? <p role="alert" className="alert">{error}</p> : <p className="sub">กำลังโหลด...</p>

  const reload = () => setVersion((v) => v + 1)
  const photosOf = (id: number) => data.photos.filter((x) => x.productId === id)
  const editing = data.products.find((p) => p.id === editingId) ?? null
  const open = (p: Product) => { setNotice(null); setError(null); setEditingId(p.id) }

  const inStatus = (p: Product, s: Status) =>
    s === 'all' ? true : s === 'nophoto' ? !photosOf(p.id).length : s === 'incomplete' ? missingFields(p).length > 0 : !p.active
  const inCategory = data.products.filter((p) => category === 'all' || p.category === category)
  const shown = inCategory.filter((p) => inStatus(p, status))
  const supplierName = (code: string | null) => data.suppliers.find((s) => s.code === code)?.name ?? code ?? '-'

  const remove = (p: Product) => setAsk({
    title: `ลบ ${p.code} ${p.name}?`, body: 'รูปสินค้าจะถูกลบด้วย ลบแล้วกู้คืนไม่ได้ ถ้าสินค้านี้เคยอยู่ในยอดขาย บิล หรือการนับ ระบบจะไม่ให้ลบ ให้เอาติ๊ก "ยังขายอยู่" ออกแทน', yes: 'ลบสินค้า',
    run: async () => { await call('DELETE', `/api/products/${p.id}`); setEditingId(null); setNotice(`ลบ ${p.code} แล้ว`); reload() },
  })
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    setError(null)
    try {
      const p = await call<Product>('POST', '/api/products', {
        category: field(f, 'category').value, name: field(f, 'name').value, price: numOrNull(field(f, 'price').value),
        unitCost: numOrNull(field(f, 'unitCost').value), supplier: field(f, 'supplier').value || null,
      })
      f.reset()
      setAdding(true)
      let failed = 0
      const why = new Set<string>()
      for (const file of newPhotos) await uploadPhoto(p.id, file).catch((err: unknown) => { failed++; why.add(fail(err)) })
      setNewPhotos([])
      setNotice(failed ? `เพิ่ม ${p.code} แล้ว แต่รูป ${failed} รูปไม่ได้ใส่ (${[...why].join(', ')})` : newPhotos.length ? `เพิ่ม ${p.code} พร้อมรูปแล้ว` : `เพิ่มแล้ว รหัส ${p.code} ใส่รูปได้เลย`)
      if (!newPhotos.length || failed) setEditingId(p.id)
      reload()
    } catch (err) {
      setError(fail(err))
    } finally {
      setAdding(false)
    }
  }

  return (
    <>
      <Sea eyebrow="รหัสสินค้า" title="สินค้า" kpiLabel="รหัสที่ยังขาย" kpi={String(data.products.filter((p) => p.active).length)}><ShopTabs on="products" /></Sea>
      {error && !editing && <p role="alert" className="alert">{error}</p>}
      {notice && <p role="status" className="ok toast">{notice}</p>}

      <div className="card">
        <h2>เพิ่มสินค้า</h2>
        <form className="row" onSubmit={add}>
          <label><span>หมวด <span className="req" aria-hidden="true">*</span></span><select name="category" required defaultValue="">
            <option value="" disabled>เลือกหมวด</option>
            {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
          </select></label>
          <label><span>ชื่อ <span className="req" aria-hidden="true">*</span></span><input name="name" required /></label>
          <label><span>ราคาขาย <span className="req" aria-hidden="true">*</span></span><input name="price" type="number" inputMode="numeric" min={0} step={1} required /></label>
          <label>ทุนต่อชิ้น<input name="unitCost" type="number" inputMode="numeric" min={0} step={1} /></label>
          <label>แหล่งซื้อ<SupplierSelect suppliers={data.suppliers} defaultValue="" onCreated={reload} /></label>
          <div className="wide photo-field">
            <span>รูปสินค้า</span>
            <PhotoPicker disabled={adding} onPick={(files) => setNewPhotos([...newPhotos, ...files])} />
            {newPhotos.length > 0 && (
              <span className="previews">
                {newPhotos.map((file, i) => (
                  <span key={i} className="preview">
                    <img src={URL.createObjectURL(file)} alt="" />
                    <button type="button" className="icon del" aria-label="เอารูปนี้ออก" onClick={() => setNewPhotos(newPhotos.filter((_, j) => j !== i))}>×</button>
                  </span>
                ))}
              </span>
            )}
          </div>
          <button disabled={adding}>{adding ? 'กำลังเพิ่ม...' : 'เพิ่ม'}</button>
        </form>
        <p className="note">* = ต้องใส่ ระบบตั้งรหัสถัดไปของหมวดให้ ทุนกับแหล่งซื้อเติมทีหลังได้ รูปใส่ได้หลายรูป</p>
      </div>

      <div className="card">
        <div className="row-head">
          <h2>รายการ ({shown.length})</h2>
          <div className="tools">
            <label className="sub">หมวด <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">ทุกหมวด</option>
              {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
            </select></label>
            <label className="sub">สถานะ <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {(Object.keys(STATUS) as Status[]).map((s) => (
                <option key={s} value={s}>{STATUS[s]}{s === 'all' ? '' : ` (${inCategory.filter((p) => inStatus(p, s)).length})`}</option>
              ))}
            </select></label>
            <div className="seg" role="group" aria-label="มุมมอง">
              <button type="button" aria-pressed={!gallery} onClick={() => setGallery(false)}>ตาราง</button>
              <button type="button" aria-pressed={gallery} onClick={() => setGallery(true)}>แกลเลอรี</button>
            </div>
          </div>
        </div>
        {shown.length === 0 && <p className="sub">ไม่มีสินค้าที่ตรงกับตัวกรอง</p>}
        {gallery ? (
          <div className="gallery">
            {shown.map((p) => {
              const [first] = photosOf(p.id)
              return (
                <article key={p.id} className={`tile${p.active ? '' : ' muted'}`}>
                  <button className="tile-open" onClick={() => open(p)} aria-label={`แก้ ${p.code} ${p.name}`}>
                    <span className="tile-img">
                      {first ? <img src={`/api/images/${first.id}`} alt="" loading="lazy" /> : <span className="nophoto"><Icon name="camera" />ยังไม่มีรูป</span>}
                      {!p.active && <span className="tile-flag">เลิกขาย</span>}
                    </span>
                    <span className="tile-body">
                      <span className="tile-row"><span className="tile-code num">{p.code}</span><span className="tile-price num">{p.price === null ? '-' : `${baht(p.price)} ฿`}</span></span>
                      <span className="tile-name">{p.name}</span>
                      {missingFields(p).length > 0 && <span className="tile-tags">{missingFields(p).map((k) => <span key={k} className="tag">ขาด{MISSING_LABEL[k]}</span>)}</span>}
                    </span>
                  </button>
                  <div className="tile-acts" onClick={(e) => e.stopPropagation()}>
                    <button className="icon" aria-label={`จัดการ ${p.code}`} aria-expanded={menuId === p.id} aria-haspopup="menu" onClick={() => setMenuId(menuId === p.id ? null : p.id)}>⋯</button>
                    {menuId === p.id && (
                      <div className="menu down" role="menu">
                        <button role="menuitem" onClick={() => { setMenuId(null); open(p) }}><Icon name="pencil" />แก้ไข</button>
                        <button role="menuitem" className="del" onClick={() => { setMenuId(null); remove(p) }}><Icon name="trash" />ลบ</button>
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : shown.length > 0 && (
          <div className="scroll"><table className="products">
            <thead><tr><th>รูป</th><th>รหัส</th><th>ชื่อ</th><th className="r">ราคา</th><th className="r">ทุน</th><th className="r">กำไร/ชิ้น</th><th>แหล่งซื้อ</th><th className="r">เหลือ</th><th className="r">ขาย 30 วัน</th><th>ยังขาด</th><th className="acts"><span className="sr">จัดการ</span></th></tr></thead>
            <tbody>
              {shown.map((p) => {
                const [first] = photosOf(p.id)
                const s = stock.get(p.id)
                const margin = p.price !== null && p.unitCost !== null ? p.price - p.unitCost : null
                return (
                  <tr key={p.id} className={`click${p.active ? '' : ' muted'}`} onClick={() => open(p)}>
                    <td>{first ? <img className="thumb" src={`/api/images/${first.id}`} alt="" loading="lazy" /> : <span className="thumb nophoto" />}</td>
                    <td className="num">{p.code}</td>
                    <td className="name">{p.name}{p.aliases.length > 0 && <span className="sub"> ({p.aliases.join(', ')})</span>}</td>
                    <td className="r num">{p.price === null ? '-' : baht(p.price)}</td>
                    <td className="r num">{p.unitCost === null ? '-' : baht(p.unitCost)}</td>
                    <td className={`r num${margin !== null && margin < 0 ? ' neg' : ''}`}>{margin === null ? '-' : baht(margin)}</td>
                    <td>{supplierName(p.supplier)}</td>
                    <td className="r num">{s?.onHand == null ? <span className="sub">ยังไม่นับ</span> : baht(s.onHand)}</td>
                    <td className="r num">{s ? baht(s.sold30) : '-'}</td>
                    <td>{missingFields(p).map((k) => <span key={k} className="tag">{MISSING_LABEL[k]}</span>)}</td>
                    <td className="acts" onClick={(e) => e.stopPropagation()}>
                      <button className="icon" aria-label={`จัดการ ${p.code}`} aria-expanded={menuId === p.id} aria-haspopup="menu" onClick={() => setMenuId(menuId === p.id ? null : p.id)}>⋯</button>
                      {menuId === p.id && (
                        <div className="menu" role="menu">
                          <button role="menuitem" onClick={() => { setMenuId(null); open(p) }}><Icon name="pencil" />แก้ไข</button>
                          <button role="menuitem" className="del" onClick={() => { setMenuId(null); remove(p) }}><Icon name="trash" />ลบ</button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
      </div>

      {editing && (
        <EditDialog
          key={editing.id} product={editing} data={data} photos={photosOf(editing.id)} error={error}
          onClose={() => { setEditingId(null); setError(null) }}
          onDone={(msg, close) => { setNotice(msg); setError(null); if (close) setEditingId(null); reload() }}
          onError={(err) => setError(fail(err))} onAsk={setAsk} onDelete={() => remove(editing)}
        />
      )}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}

      <Categories data={data} onAsk={setAsk} onDone={(msg) => { setNotice(msg); setError(null); reload() }} onError={(err) => setError(fail(err))} />
      <Suppliers data={data} onAsk={setAsk} onDone={(msg) => { setNotice(msg); setError(null); reload() }} onError={(err) => setError(fail(err))} />
    </>
  )
}

/** Edit one product in a modal, so the list stays where it was. */
function EditDialog({ product: p, data, photos, error, onClose, onDone, onError, onAsk, onDelete }: {
  product: Product; data: Data; photos: { id: number }[]; error: string | null
  onClose: () => void; onDone: (msg: string, close: boolean) => void; onError: (err: unknown) => void; onAsk: (a: Ask) => void; onDelete: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [cat, setCat] = useState(p.category)
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])

  // Same rule as the server: codes and nicknames of every product count as used
  const newCode = cat === p.category ? null : nextCode(cat, data.products.flatMap((x) => [x.code, ...x.aliases]))
  const run = async (job: () => Promise<string>, close: boolean) => {
    setBusy(true)
    try { onDone(await job(), close) } catch (err) { onError(err) } finally { setBusy(false) }
  }
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    run(async () => {
      const row = await call<Product>('PATCH', `/api/products/${p.id}`, {
        category: cat, name: field(f, 'name').value, nameEn: field(f, 'nameEn').value, price: numOrNull(field(f, 'price').value), unitCost: numOrNull(field(f, 'unitCost').value),
        supplier: field(f, 'supplier').value, aliases: field(f, 'aliases').value.split(','), note: field(f, 'note').value, active: field(f, 'active').checked,
      })
      return row.code === p.code ? `บันทึก ${row.code} แล้ว` : `บันทึกแล้ว ${p.code} ย้ายเป็น ${row.code}`
    }, true)
  }
  const addPhotos = (files: File[]) => run(async () => {
    for (const file of files) await uploadPhoto(p.id, file)
    return `เพิ่มรูป ${p.code} แล้ว ${files.length} รูป`
  }, false)

  return (
    <dialog ref={ref} className="edit" onClose={onClose} aria-labelledby="edit-title">
      <div className="row-head">
        <h2 id="edit-title">แก้ {p.code}</h2>
        <button type="button" className="link" onClick={() => ref.current?.close()}>ปิด</button>
      </div>
      {error && <p role="alert" className="alert">{error}</p>}
      <form className="row" onSubmit={save}>
        <label><span>หมวด <span className="req" aria-hidden="true">*</span></span><select name="category" value={cat} onChange={(e) => setCat(e.target.value)}>
          {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
        </select></label>
        <p className="sub code-preview">
          รหัส <b className="num">{p.code}</b>
          {newCode && <> จะเปลี่ยนเป็น <b className="num">{newCode}</b> (รหัสเดิมเก็บไว้ในชื่อเล่น ใบจดเก่ายังอ่านตรง)</>}
        </p>
        <label><span>ชื่อ <span className="req" aria-hidden="true">*</span></span><input name="name" required defaultValue={p.name} /></label>
        <label>ชื่ออังกฤษ<input name="nameEn" defaultValue={p.nameEn ?? ''} /></label>
        <label><span>ราคาขาย <span className="req" aria-hidden="true">*</span></span><input name="price" type="number" inputMode="numeric" min={0} step={1} required defaultValue={p.price ?? ''} /></label>
        <label>ทุนต่อชิ้น<input name="unitCost" type="number" inputMode="numeric" min={0} step={1} defaultValue={p.unitCost ?? ''} /></label>
        <label>แหล่งซื้อ<SupplierSelect suppliers={data.suppliers} defaultValue={p.supplier ?? ''} onCreated={() => onDone('เพิ่มแหล่งซื้อแล้ว', false)} /></label>
        <label className="wide">ชื่อที่พนักงานเขียนในใบจด<input name="aliases" placeholder="เช่น สร้อยเชือก, rope" defaultValue={p.aliases.join(', ')} /><span className="hint">ใส่ได้หลายชื่อ คั่นด้วย , ให้ระบบอ่านใบจดแล้วรู้ว่าเป็นสินค้านี้ แม้พนักงานไม่ได้เขียนรหัส</span></label>
        <label>หมายเหตุ<input name="note" defaultValue={p.note ?? ''} /></label>
        <label className="check"><input name="active" type="checkbox" defaultChecked={p.active} />ยังขายอยู่</label>
        <div className="actions">
          <button disabled={busy}>บันทึก</button>
          <button type="button" className="secondary" onClick={() => ref.current?.close()}>ยกเลิก</button>
        </div>
      </form>

      <h3>รูปสินค้า</h3>
      {photos.length === 0 && <p className="sub">ยังไม่มีรูป</p>}
      <div className="photos">
        {photos.map((x) => (
          <figure key={x.id}>
            <a href={`/api/images/${x.id}`} target="_blank" rel="noreferrer"><img src={`/api/images/${x.id}`} alt={`${p.code} ${p.name}`} loading="lazy" /></a>
            <button className="link" disabled={busy} onClick={() => onAsk({ title: 'ลบรูปนี้?', body: 'ลบแล้วกู้คืนไม่ได้', yes: 'ลบรูป', run: async () => { await call('DELETE', `/api/images/${x.id}`); onDone('ลบรูปแล้ว', false) } })}>ลบรูป</button>
          </figure>
        ))}
      </div>
      <div className="photo-field"><span>เพิ่มรูปสินค้า</span><PhotoPicker disabled={busy} onPick={addPhotos} /></div>

      <div className="danger-zone">
        <p className="sub">ลบได้เฉพาะสินค้าที่ยังไม่เคยอยู่ในยอดขาย บิล หรือการนับ ถ้าเคยมีแล้วให้เอาติ๊ก "ยังขายอยู่" ออกแทน</p>
        <button type="button" className="danger" disabled={busy} onClick={onDelete}>ลบสินค้า</button>
      </div>
    </dialog>
  )
}

function Categories({ data, onDone, onError, onAsk }: { data: Data; onDone: (msg: string) => void; onError: (err: unknown) => void; onAsk: (a: Ask) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const act = async (job: () => Promise<unknown>, msg: string) => { try { await job(); onDone(msg) } catch (err) { onError(err) } }
  const rename = (code: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = field(e.currentTarget, 'newName').value
    act(async () => { await call('PATCH', `/api/categories/${code}`, { name }); setRenaming(null) }, `แก้ชื่อหมวด ${code} แล้ว`)
  }
  const add = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    const code = field(f, 'code').value.trim().toUpperCase()
    act(async () => { await call('POST', '/api/categories', { code, name: field(f, 'catName').value }); f.reset() }, `เพิ่มหมวด ${code} แล้ว`)
  }
  return (
    <details className="card">
      <summary><h2>หมวดสินค้า ({data.categories.length})</h2></summary>
      <div className="scroll"><table>
        <thead><tr><th>รหัสหมวด</th><th>ชื่อ</th><th className="r">สินค้า</th><th /></tr></thead>
        <tbody>
          {data.categories.map((c) => {
            const used = data.products.filter((p) => p.category === c.code).length
            return (
              <tr key={c.code}>
                <td className="num">{c.code}</td>
                <td>{renaming === c.code ? (
                  <form className="row inline-edit" onSubmit={rename(c.code)}>
                    <input name="newName" required defaultValue={c.name} aria-label={`ชื่อใหม่ของหมวด ${c.code}`} autoFocus />
                    <button>บันทึก</button>
                    <button type="button" className="secondary" onClick={() => setRenaming(null)}>ยกเลิก</button>
                  </form>
                ) : c.name}</td>
                <td className="r num">{used}</td>
                <td className="r">
                  {renaming !== c.code && <button className="link" onClick={() => setRenaming(c.code)}>แก้ชื่อ</button>}
                  {used === 0 && <button className="link" onClick={() => onAsk({ title: `ลบหมวด ${c.code} ${c.name}?`, body: 'หมวดนี้ยังไม่มีสินค้า ลบแล้วเพิ่มใหม่ได้', yes: 'ลบหมวด', run: async () => { await call('DELETE', `/api/categories/${c.code}`); onDone(`ลบหมวด ${c.code} แล้ว`) } })}>ลบ</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <h3>เพิ่มหมวด</h3>
      <form className="row" onSubmit={add}>
        <label>รหัสหมวด (อังกฤษ 2 ตัว)<input name="code" required pattern="[A-Za-z]{2}" maxLength={2} placeholder="KC" style={{ textTransform: 'uppercase', width: '7rem' }} /></label>
        <label>ชื่อหมวด<input name="catName" required placeholder="Keychain" /></label>
        <button>เพิ่มหมวด</button>
      </form>
      <p className="note">ลบได้เฉพาะหมวดที่ยังไม่มีสินค้า รหัสหมวดแก้ไม่ได้ เพราะเป็นตัวหน้าของรหัสสินค้า ถ้าพิมพ์ผิดให้ลบแล้วเพิ่มใหม่</p>
    </details>
  )
}

const SUPPLIER_TYPE = { wholesale: 'ร้านส่ง', self_made: 'ทำเอง' } as const

/** Where products come from: add, edit inline, delete only when no product uses it. */
function Suppliers({ data, onDone, onError, onAsk }: { data: Data; onDone: (msg: string) => void; onError: (err: unknown) => void; onAsk: (a: Ask) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const act = async (job: () => Promise<unknown>, msg: string) => { try { await job(); onDone(msg) } catch (err) { onError(err) } }
  const read = (f: HTMLFormElement) => ({ name: field(f, 'supName').value, type: field(f, 'supType').value, hasBill: field(f, 'supBill').checked, note: field(f, 'supNote').value })
  const add = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = e.currentTarget
    const v = read(f)
    act(async () => { await call('POST', '/api/suppliers', v); f.reset() }, `เพิ่มแหล่งซื้อ ${v.name.trim()} แล้ว`)
  }
  const save = (code: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const v = read(e.currentTarget)
    act(async () => { await call('PATCH', `/api/suppliers/${code}`, v); setEditing(null) }, `แก้แหล่งซื้อ ${v.name.trim()} แล้ว`)
  }
  const fields = (s?: Supplier) => (
    <>
      <label>ชื่อ<input name="supName" required defaultValue={s?.name} placeholder="เช่น ร้านส่งตลาดเก่า" /></label>
      <label>ประเภท<select name="supType" defaultValue={s?.type ?? 'wholesale'}>
        {Object.entries(SUPPLIER_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>
      <label>หมายเหตุ<input name="supNote" defaultValue={s?.note ?? ''} /></label>
      <label className="check"><input name="supBill" type="checkbox" defaultChecked={s?.hasBill ?? true} />มีบิล</label>
    </>
  )
  return (
    <details className="card" id="suppliers">
      <summary><h2>แหล่งซื้อ ({data.suppliers.length})</h2></summary>
      <div className="scroll"><table>
        <thead><tr><th>ชื่อ</th><th>ประเภท</th><th>มีบิล</th><th>หมายเหตุ</th><th className="r">สินค้า</th><th /></tr></thead>
        <tbody>
          {data.suppliers.map((s) => {
            const used = data.products.filter((p) => p.supplier === s.code).length
            return editing === s.code ? (
              <tr key={s.code}><td colSpan={6}>
                <form className="row" onSubmit={save(s.code)}>
                  {fields(s)}
                  <div className="actions">
                    <button>บันทึก</button>
                    <button type="button" className="secondary" onClick={() => setEditing(null)}>ยกเลิก</button>
                  </div>
                </form>
              </td></tr>
            ) : (
              <tr key={s.code}>
                <td>{s.name}</td>
                <td>{SUPPLIER_TYPE[s.type]}</td>
                <td>{s.hasBill ? 'มี' : 'ไม่มี'}</td>
                <td>{s.note ?? '-'}</td>
                <td className="r num">{used}</td>
                <td className="r">
                  <button className="link" onClick={() => setEditing(s.code)}>แก้</button>
                  {used === 0 && <button className="link" onClick={() => onAsk({ title: `ลบแหล่งซื้อ ${s.name}?`, body: 'ยังไม่มีสินค้าที่ใช้แหล่งซื้อนี้ ลบแล้วเพิ่มใหม่ได้', yes: 'ลบแหล่งซื้อ', run: async () => { await call('DELETE', `/api/suppliers/${s.code}`); onDone(`ลบแหล่งซื้อ ${s.name} แล้ว`) } })}>ลบ</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <h3>เพิ่มแหล่งซื้อ</h3>
      <form className="row" onSubmit={add}>
        {fields()}
        <button>เพิ่มแหล่งซื้อ</button>
      </form>
      <p className="note">ลบได้เฉพาะแหล่งซื้อที่ยังไม่มีสินค้าใช้ ชื่อแหล่งซื้อจะขึ้นเป็นตัวเลือกในช่อง "ร้านที่ซื้อ" ของบิลด้วย</p>
    </details>
  )
}

/** Supplier picker: custom list (styled, unlike a native select) whose last row adds a new supplier and selects it. */
function SupplierSelect({ suppliers, defaultValue, onCreated }: { suppliers: Supplier[]; defaultValue: string; onCreated: () => void }) {
  const [value, setValue] = useState(defaultValue)
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('mousedown', out)
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true) }
  }, [open])
  const choose = (code: string) => { setValue(code); setOpen(false) }
  const current = suppliers.find((s) => s.code === value)
  return (
    <span className="picklist" ref={box}>
      <input type="hidden" name="supplier" value={value} />
      <button type="button" className="picklist-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={current ? '' : 'muted-text'}>{current?.name ?? 'ยังไม่รู้'}</span><Icon name="down" />
      </button>
      {open && (
        <span className="picklist-menu" role="listbox">
          <button type="button" role="option" aria-selected={value === ''} onClick={() => choose('')}>ยังไม่รู้</button>
          {suppliers.map((s) => (
            <button type="button" role="option" key={s.code} aria-selected={value === s.code} onClick={() => choose(s.code)}>
              <span>{s.name}</span><span className="picklist-sub">{SUPPLIER_TYPE[s.type]}{s.hasBill ? '' : ' · ไม่มีบิล'}</span>
            </button>
          ))}
          <button type="button" className="picklist-add" onClick={() => { setOpen(false); setAdding(true) }}>+ เพิ่มแหล่งซื้อใหม่</button>
        </span>
      )}
      {adding && createPortal(<NewSupplier onClose={() => setAdding(false)} onSaved={(code) => { setValue(code); onCreated() }} />, document.body)}
    </span>
  )
}

function NewSupplier({ onClose, onSaved }: { onClose: () => void; onSaved: (code: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const f = e.currentTarget
    setBusy(true)
    setError(null)
    try {
      const row = await call<{ code: string }>('POST', '/api/suppliers', { name: field(f, 'supName').value, type: field(f, 'supType').value, hasBill: field(f, 'supBill').checked, note: field(f, 'supNote').value })
      onSaved(row.code)
      ref.current?.close()
    } catch (err) { setError(fail(err)) } finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} className="edit narrow" onClose={onClose} aria-labelledby="newsup-title">
      <div className="row-head"><h2 id="newsup-title">เพิ่มแหล่งซื้อ</h2><button type="button" className="link" onClick={() => ref.current?.close()}>ปิด</button></div>
      <form className="row" onSubmit={save}>
        <label className="wide"><span>ชื่อร้าน <span className="req" aria-hidden="true">*</span></span><input name="supName" required autoFocus placeholder="เช่น ร้านส่งตลาดเก่า" /></label>
        <label>ประเภท<select name="supType" defaultValue="wholesale">{Object.entries(SUPPLIER_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="check"><input name="supBill" type="checkbox" defaultChecked />มีบิล</label>
        <label className="wide">หมายเหตุ<input name="supNote" /></label>
        {error && <p role="alert" className="alert wide">{error}</p>}
        <div className="actions wide">
          <button disabled={busy}>{busy ? 'กำลังบันทึก...' : 'เพิ่มแหล่งซื้อ'}</button>
          <button type="button" className="secondary" onClick={() => ref.current?.close()}>ยกเลิก</button>
        </div>
      </form>
    </dialog>
  )
}
