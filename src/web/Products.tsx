import { useEffect, useState } from 'react'
import { missingFields } from '@/domain/product'
import { baht, call, numOrNull, shrinkPhoto } from './lib'
import { Sea, ShopTabs } from './Sea'

type Product = {
  id: number; code: string; category: string; name: string; nameEn: string | null; aliases: string[]
  price: number | null; unitCost: number | null; supplier: string | null; active: boolean; note: string | null
}
type Data = { products: Product[]; categories: { code: string; name: string }[]; suppliers: { code: string; name: string }[]; photos: { id: number; productId: number }[] }

const MISSING_LABEL = { price: 'ราคา', unitCost: 'ทุน', supplier: 'แหล่งซื้อ' } as const

/** Product list: add with only category + name, fill the rest later, filter what is still missing. */
export function Products() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState<Product | null>(null)
  const [version, setVersion] = useState(0)
  const [gallery, setGallery] = useState(false)

  useEffect(() => {
    fetch('/api/products').then(async (r) => (r.ok ? setData(await r.json()) : setError('โหลดรายการสินค้าไม่สำเร็จ')))
  }, [version])

  if (!data) return error ? <p role="alert" className="alert">{error}</p> : <p className="sub">กำลังโหลด...</p>

  const val = (f: HTMLFormElement, name: string) => (f.elements.namedItem(name) as HTMLInputElement)
  const save = async (e: React.FormEvent<HTMLFormElement>, job: (f: HTMLFormElement) => Promise<string>) => {
    e.preventDefault()
    const f = e.currentTarget
    setError(null)
    try {
      setNotice(await job(f))
      f.reset()
      setEditing(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const shown = data.products.filter((p) =>
    filter === 'all' ? true : filter === 'nophoto' ? !photosOf(p.id).length : filter === 'incomplete' ? missingFields(p).length > 0 : filter === 'inactive' ? !p.active : p.category === filter,
  )
  const incomplete = data.products.filter((p) => missingFields(p).length > 0).length
  const photosOf = (id: number) => data.photos.filter((x) => x.productId === id)
  const act = async (job: () => Promise<unknown>, done: string) => {
    setError(null)
    try { await job(); setNotice(done); setVersion((v) => v + 1) } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }
  const addPhoto = (p: Product, input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (file) act(async () => {
      const photo = await shrinkPhoto(file)
            const r = await fetch(`/api/products/${p.id}/photos`, { method: 'POST', headers: { 'content-type': photo.type }, body: photo })
      input.value = ''
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'อัปโหลดไม่สำเร็จ')
    }, `เพิ่มรูป ${p.code} แล้ว`)
  }
  const supplierName = (code: string | null) => data.suppliers.find((s) => s.code === code)?.name ?? code ?? '-'

  return (
    <>
      <Sea eyebrow="รหัสสินค้า" title="สินค้า" kpiLabel="รหัสที่ยังขาย" kpi={String(data.products.filter((p) => p.active).length)}><ShopTabs on="products" /></Sea>
      {error && <p role="alert" className="alert">{error}</p>}
      {notice && <p role="status" className="ok">{notice}</p>}

      {editing ? (
        // key: a fresh form per product, else React reuses the add form's select and keeps its old value
        <div className="card" key={editing.id}>
          <h2>แก้ {editing.code}</h2>
          <form className="row" onSubmit={(e) => save(e, async (f) => {
            await call('PATCH', `/api/products/${editing.id}`, {
              code: val(f, 'code').value, category: val(f, 'category').value, name: val(f, 'name').value, nameEn: val(f, 'nameEn').value, price: numOrNull(val(f, 'price').value), unitCost: numOrNull(val(f, 'unitCost').value),
              supplier: val(f, 'supplier').value, aliases: val(f, 'aliases').value.split(','), note: val(f, 'note').value, active: val(f, 'active').checked,
            })
            return `บันทึก ${val(f, 'code').value.trim().toUpperCase()} แล้ว`
          })}>
            <label>รหัส<input name="code" required pattern="[A-Za-z]{2}-[0-9]{3}" title="แบบ AB-001" defaultValue={editing.code} /></label>
            <label>หมวด<select name="category" defaultValue={editing.category}>
              {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
            </select></label>
            <label>ชื่อ<input name="name" required defaultValue={editing.name} /></label>
            <label>ชื่ออังกฤษ<input name="nameEn" defaultValue={editing.nameEn ?? ''} /></label>
            <label>ราคาขาย<input name="price" type="number" inputMode="numeric" min={0} step={1} defaultValue={editing.price ?? ''} /></label>
            <label>ทุนต่อชิ้น<input name="unitCost" type="number" inputMode="numeric" min={0} step={1} defaultValue={editing.unitCost ?? ''} /></label>
            <label>แหล่งซื้อ<select name="supplier" defaultValue={editing.supplier ?? ''}>
              <option value="">ยังไม่รู้</option>
              {data.suppliers.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select></label>
            <label>ชื่อเล่นที่พนักงานเขียน (คั่นด้วย ,)<input name="aliases" defaultValue={editing.aliases.join(', ')} /></label>
            <label>หมายเหตุ<input name="note" defaultValue={editing.note ?? ''} /></label>
            <label className="check"><input name="active" type="checkbox" defaultChecked={editing.active} />ยังขายอยู่</label>
            <button>บันทึก</button>
            <button type="button" className="secondary" onClick={() => setEditing(null)}>ยกเลิก</button>
            <button type="button" className="danger" onClick={() => confirm(`ลบ ${editing.code} ${editing.name}? รูปสินค้าจะถูกลบด้วย ลบแล้วกู้คืนไม่ได้`) && act(async () => { await call('DELETE', `/api/products/${editing.id}`); setEditing(null) }, `ลบ ${editing.code} แล้ว`)}>ลบสินค้า</button>
          </form>
          <p className="note">แก้รหัสเองได้ (2 ตัวอักษรหน้ารหัสคือหมวด) หรือเปลี่ยนหมวดให้ได้รหัสถัดไปของหมวดนั้น รหัสเดิมเก็บไว้ในชื่อเล่น จึงไม่ถูกใช้ซ้ำ และใบจดเก่ายังอ่านตรง</p>
          <h3>รูปสินค้า</h3>
          <div className="photos">
            {photosOf(editing.id).map((x) => (
              <figure key={x.id}>
                <a href={`/api/images/${x.id}`} target="_blank" rel="noreferrer"><img src={`/api/images/${x.id}`} alt={`${editing.code} ${editing.name}`} loading="lazy" /></a>
                <button className="link" onClick={() => confirm('ลบรูปนี้?') && act(() => call('DELETE', `/api/images/${x.id}`), 'ลบรูปแล้ว')}>ลบรูป</button>
              </figure>
            ))}
          </div>
          <label className="upload">เพิ่มรูปสินค้า<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => addPhoto(editing, e.currentTarget)} /></label>
        </div>
      ) : (
        <div className="card">
          <h2>เพิ่มสินค้า</h2>
          <form className="row" onSubmit={(e) => save(e, async (f) => {
            const p = await call<Product>('POST', '/api/products', {
              category: val(f, 'category').value, name: val(f, 'name').value, price: numOrNull(val(f, 'price').value), unitCost: numOrNull(val(f, 'unitCost').value),
            })
            return `เพิ่มแล้ว รหัส ${p.code}`
          })}>
            <label>หมวด<select name="category" required>
              {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
            </select></label>
            <label>ชื่อ<input name="name" required /></label>
            <label>ราคาขาย<input name="price" type="number" inputMode="numeric" min={0} step={1} /></label>
            <label>ทุนต่อชิ้น<input name="unitCost" type="number" inputMode="numeric" min={0} step={1} /></label>
            <button>เพิ่ม</button>
          </form>
          <p className="note">ต้องมีแค่หมวดกับชื่อ ระบบตั้งรหัสถัดไปของหมวดให้ ราคา ทุน แหล่งซื้อ เติมทีหลังได้</p>
        </div>
      )}

      <div className="card">
        <div className="row-head">
          <h2>รายการ ({shown.length})</h2>
          <label className="sub">แสดง <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">ทั้งหมด</option>
            <option value="nophoto">ยังไม่มีรูป ({data.products.filter((p) => !photosOf(p.id).length).length})</option>
            <option value="incomplete">ข้อมูลยังไม่ครบ ({incomplete})</option>
            <option value="inactive">เลิกขายแล้ว</option>
            {data.categories.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
          </select></label>
          <button className="secondary" onClick={() => setGallery((g) => !g)}>{gallery ? 'ดูเป็นตาราง' : 'ดูเป็นแกลเลอรี'}</button>
        </div>
        {gallery ? (
          <div className="gallery">
            {shown.map((p) => {
              const [first] = photosOf(p.id)
              return (
                <button key={p.id} className={`tile${p.active ? '' : ' muted'}`} onClick={() => { setNotice(null); setEditing(p); scrollTo({ top: 0 }) }}>
                  {first ? <img src={`/api/images/${first.id}`} alt="" loading="lazy" /> : <span className="nophoto">ยังไม่มีรูป</span>}
                  <span className="num">{p.code}</span>
                  <span>{p.name}</span>
                  <span className="num">{p.price === null ? '-' : `${baht(p.price)} บาท`}</span>
                </button>
              )
            })}
          </div>
        ) : (
        <div className="scroll"><table>
            <thead><tr><th>รหัส</th><th>ชื่อ</th><th className="r">ราคา</th><th className="r">ทุน</th><th>แหล่งซื้อ</th><th>ยังขาด</th><th /></tr></thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className={p.active ? '' : 'muted'}>
                  <td className="num">{p.code}</td>
                  <td>{p.name}{p.aliases.length > 0 && <span className="sub"> ({p.aliases.join(', ')})</span>}</td>
                  <td className="r num">{p.price === null ? '-' : baht(p.price)}</td>
                  <td className="r num">{p.unitCost === null ? '-' : baht(p.unitCost)}</td>
                  <td>{supplierName(p.supplier)}</td>
                  <td>{missingFields(p).map((k) => <span key={k} className="tag">{MISSING_LABEL[k]}</span>)}</td>
                  <td className="r"><button className="link" onClick={() => { setNotice(null); setEditing(p); scrollTo({ top: 0 }) }}>แก้</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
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
                  <td>{c.name}</td>
                  <td className="r num">{used}</td>
                  <td className="r">
                    <button className="link" onClick={() => { const name = prompt(`ชื่อใหม่ของหมวด ${c.code}`, c.name); if (name?.trim()) act(() => call('PATCH', `/api/categories/${c.code}`, { name }), `แก้ชื่อหมวด ${c.code} แล้ว`) }}>แก้ชื่อ</button>
                    {used === 0 && <button className="link" onClick={() => confirm(`ลบหมวด ${c.code} ${c.name}?`) && act(() => call('DELETE', `/api/categories/${c.code}`), `ลบหมวด ${c.code} แล้ว`)}>ลบ</button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
        <h3>เพิ่มหมวด</h3>
        <form className="row" onSubmit={(e) => save(e, async (f) => {
          const code = val(f, 'code').value.trim().toUpperCase()
          await call('POST', '/api/categories', { code, name: val(f, 'catName').value })
          return `เพิ่มหมวด ${code} แล้ว`
        })}>
          <label>รหัสหมวด (อังกฤษ 2 ตัว)<input name="code" required pattern="[A-Za-z]{2}" maxLength={2} placeholder="KC" style={{ textTransform: 'uppercase', width: '7rem' }} /></label>
          <label>ชื่อหมวด<input name="catName" required placeholder="Keychain" /></label>
          <button>เพิ่มหมวด</button>
        </form>
        <p className="note">ลบได้เฉพาะหมวดที่ยังไม่มีสินค้า รหัสหมวดแก้ไม่ได้ เพราะเป็นตัวหน้าของรหัสสินค้า ถ้าพิมพ์ผิดให้ลบแล้วเพิ่มใหม่</p>
      </details>
    </>
  )
}
