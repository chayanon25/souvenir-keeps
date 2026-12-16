// Loads the owner's product list into the website. Columns: code,name_th,name_my,price,active (Y/N), optional name_en,supplier_code,note.
//   pnpm import:products /path/to/product_list.csv            -> Cloudflare D1
//   pnpm import:products /path/to/product_list.csv --local    -> local D1
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseProductsCsv } from '../src/worker/import/parseCsv'
import { productsToSql } from '../src/worker/import/toSql'

const file = process.argv[2]
if (!file) throw new Error('ใช้: pnpm import:products <product_list.csv>')
const products = parseProductsCsv(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
mkdirSync('data-private', { recursive: true })
writeFileSync('data-private/products.sql', productsToSql(products))
execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'souvenir-keeps', process.argv.includes('--local') ? '--local' : '--remote', '--file=data-private/products.sql', '--yes'], { stdio: 'inherit' })
console.log(`นำเข้า ${products.length} รหัสแล้ว`)
