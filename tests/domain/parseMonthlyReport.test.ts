import { describe, expect, it } from 'vitest'
import { parseMonthlyReport } from '@/worker/import/parseMonthlyReport'
import { parseProductsCsv, parseSuppliersCsv } from '@/worker/import/parseCsv'

// Made-up report in the same shape as the owner's monthly reports.
const REPORT = `# รายงานเดือน ทดสอบ

## สรุป

| รายการ | บาท |
|---|---:|
| ยอดขายรวม | 4,390 |

## ยอดขายรายวัน

| วันที่ | ยอดขาย | ยอดขาย - 400 | หมายเหตุ | ไฟล์รูป |
|---|---:|---:|---|---|
| 1 | 3,040 | +2,640 | | IMG_1 |
| 2 | 0 | -400 | **ติดลบ** เปิดร้านแต่ขายไม่ได้ | IMG_2 |
| 3 | - | - | ไม่มีรูป = ร้านปิด | |
| 4 | 1,350 | +950 | | IMG_3 |
| **รวม** | **4,390** | | | |

## บิลซื้อสินค้า

| วันที่ | ร้าน | ยอดเงิน | หมายเหตุ | ไฟล์รูป |
|---|---|---:|---|---|
| 8 พ.ย. | บิลเลขที่ 1 | 3,957 | จ่ายเงินสด | IMG_9 |
| 16 พ.ย. | ร้านค้าส่ง (ของจิ๋ว) | 120 | | ไม่มีบิล บันทึกเอง |
| **รวม** | | **4,077** | | |
`

const REPORT_NO_BILLS = `## ยอดขายรายวัน

| วันที่ | ยอดขาย | ยอดขาย - 400 | หมายเหตุ | ไฟล์รูป |
|---|---:|---:|---|---|
| 1 | 500 | +100 | | |
`

describe('parseMonthlyReport', () => {
  it('reads open, zero-sale and closed days', () => {
    const m = parseMonthlyReport(REPORT, '2026-11')
    expect(m.month).toBe('2026-11')
    expect(m.days).toEqual([
      { date: '2026-11-01', status: 'confirmed', sales: 3040 },
      { date: '2026-11-02', status: 'confirmed', sales: 0 },
      { date: '2026-11-03', status: 'closed', sales: 0 },
      { date: '2026-11-04', status: 'confirmed', sales: 1350 },
    ])
  })

  it('reads bills and marks the ones without a receipt', () => {
    const m = parseMonthlyReport(REPORT, '2026-11')
    expect(m.bills).toEqual([
      { date: '2026-11-08', vendor: 'บิลเลขที่ 1', total: 3957, hasReceipt: true },
      { date: '2026-11-16', vendor: 'ร้านค้าส่ง (ของจิ๋ว)', total: 120, hasReceipt: false },
    ])
  })

  it('handles a month without a bills section', () => {
    expect(parseMonthlyReport(REPORT_NO_BILLS, '2026-10').bills).toEqual([])
  })

  it('refuses a report with no daily table', () => {
    expect(() => parseMonthlyReport('# nothing', '2026-10')).toThrow()
  })
})

describe('CSV parsers', () => {
  it('reads products with quoted commas and blank prices', () => {
    const csv = 'code,category,name_th,name_en,price,unit_cost,cost_status,cost_source,supplier_code,old_codes_2568,sold_sep2569,active,note\n' +
      'BR-001,Bracelet,กำไล,"Rope, shell bracelet",100,,(ต้องยืนยัน),x,MAKER-1,BL01,48,Y,note\n' +
      'MG-001,Magnet,แม่เหล็ก,Magnet,,,(ต้องยืนยัน),,,,0,N,\n'
    expect(parseProductsCsv(csv)).toEqual([
      { code: 'BR-001', category: 'BR', nameTh: 'กำไล', nameEn: 'Rope, shell bracelet', price: 100, supplierCode: 'MAKER-1', oldCodes: 'BL01', active: true, note: 'note', aliases: [] },
      { code: 'MG-001', category: 'MG', nameTh: 'แม่เหล็ก', nameEn: 'Magnet', price: null, supplierCode: null, oldCodes: null, active: false, note: null, aliases: [] },
    ])
  })

  it('treats an unknown supplier placeholder like SP-? as no supplier', () => {
    const csv = 'code,category,name_th,name_en,price,unit_cost,cost_status,cost_source,supplier_code,old_codes_2568,sold_sep2569,active,note\n' +
      'WD-001,Wood,งูไม้,Wooden snake,100,,,,SP-?,,0,Y,\n'
    expect(parseProductsCsv(csv)[0]?.supplierCode).toBeNull()
  })

  it('reads suppliers', () => {
    const csv = 'supplier_code,name,type,has_bill,contact,note\nSP-01,Shop A,wholesale,Y,,n1\nMAKER-1,Maker,self_made,N,,\n'
    expect(parseSuppliersCsv(csv)).toEqual([
      { code: 'SP-01', name: 'Shop A', type: 'wholesale', hasBill: true, note: 'n1' },
      { code: 'MAKER-1', name: 'Maker', type: 'self_made', hasBill: false, note: null },
    ])
  })
})
