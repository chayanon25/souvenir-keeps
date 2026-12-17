/** Page header for every screen: a band of sea with the page title, one key number and slow waves into the sand. */

// Each layer is two identical periods wide, so sliding it -50% loops without a seam
function crest(y: number, a: number) {
  let d = `M0 ${y}`
  for (let x = 0; x < 2880; x += 360) d += ` Q${x + 180} ${(x / 360) % 2 ? y + a : y - a} ${x + 360} ${y}`
  return `${d} V100 H0Z`
}
const LAYERS = [['l1', crest(40, 26)], ['l2', crest(45, 20)], ['l3', crest(50, 16)]] as const

export function Sea({ eyebrow, title, kpiLabel, kpi, loss, children }: {
  eyebrow?: React.ReactNode
  title: React.ReactNode
  kpiLabel?: string
  kpi?: string
  loss?: boolean
  children?: React.ReactNode
}) {
  return (
    <header className="sea">
      <div className="sea-in">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
          {children}
        </div>
        {kpi !== undefined && <div className="sea-kpi"><p>{kpiLabel}</p><span className={`big ${loss ? 'loss' : ''}`}>{kpi}</span></div>}
      </div>
      <div className="waves" aria-hidden="true">
        {LAYERS.map(([c, d]) => <svg key={c} className={c} viewBox="0 0 2880 100" preserveAspectRatio="none"><path d={d} /></svg>)}
      </div>
    </header>
  )
}

const PATHS = {
  home: 'm3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  chart: 'M3 3v18h18M18 17V9M13 17V5M8 17v-3',
  box: 'm7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4',
  check: 'M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 14l2 2 4-4',
  receipt: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11',
  cal: 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M16 2v4M8 2v4M3 10h18',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  info: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20M12 16v-4M12 8h.01',
  pencil: 'M21.17 6.81a2.83 2.83 0 0 0-4-4L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5zM15 5l4 4',
  trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6',
  camera: 'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  down: 'm6 9 6 6 6-6',
  left: 'm15 18-6-6 6-6',
  right: 'm9 18 6-6-6-6',
}

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

/** Products and stock share one menu item; these tabs switch between them. */
export const ShopTabs = ({ on }: { on: 'products' | 'stock' }) => (
  <nav className="tabs" aria-label="สินค้าและสต็อก">
    <a href="#/products" className={on === 'products' ? 'on' : ''} aria-current={on === 'products' ? 'page' : undefined}>รายการ</a>
    <a href="#/stock" className={on === 'stock' ? 'on' : ''} aria-current={on === 'stock' ? 'page' : undefined}>นับสต็อก</a>
  </nav>
)
