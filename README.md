# Souvenir Keeps

Back office for a small souvenir kiosk in Phuket, Thailand. Built for one owner and one staff member, on free tiers only.

![Monthly profit and loss](docs/screens/month.png)

## The problem

- The staff member writes each day's sales in a paper notebook, often in Burmese, and sends photos over LINE every evening.
- The owner read the handwriting and built the monthly profit and loss by hand.
- There was no product cost, stock or sales-by-product data to decide what to buy or drop.

## How it works

Staff keep the notebook. Nothing new to learn: they send the photo to the shop's LINE Official Account instead of a private chat.

```mermaid
flowchart LR
  S[Staff: notebook photo] -->|LINE OA| W[Cloudflare Worker]
  W -->|photo| R2[(R2)]
  W -->|day: received| D1[(D1)]
  M[Claude on the owner's Mac<br/>nightly task] -->|wrangler: read photos,<br/>save structured lines| D1
  D1 --> B[Web back office]
  O[Owner] -->|review, fix, confirm| B
  O -->|bill photos| B
```

1. The LINE webhook stores each photo and message under that day's report.
2. Every night a scheduled Claude task on the owner's Mac pulls the waiting photos, reads them into sale lines (item, qty, price, product code when sure) and files them as `pending_review`. Bill photos the owner uploads are read the same way into draft bills with line items.
3. The owner checks each day on the website and confirms it. Only confirmed days and bills count in reports. The reader never confirms anything itself.

A paid vision API (Gemini) was the first reader. It is still wired in and switchable in Settings, but the shop runs on the Mac reader to stay free.

## Features

- **Today**: type a day's total by hand, see which days have no record, this month at a glance.
- **Review**: photo next to the read lines, edit, match product codes, confirm or ask for a re-read.
- **Monthly report**: sales, wages (per open day), rent, purchase bills, profit before and after stock purchases, days where sales did not cover the wage. Print to PDF, export CSV, close the month to freeze its numbers.
- **Products**: codes (`BR-001` style), price, cost, photos and a gallery.
- **Stock**: received from confirmed bills, sold from confirmed days, end-of-day counts, best and slow sellers.
- **Settings**: approve LINE staff, owner or staff role, which reader is on.

| Today | Stock |
|---|---|
| ![Today](docs/screens/today.png) | ![Stock](docs/screens/stock.png) |

![Products](docs/screens/products.png)

Screenshots use generated demo data (`pnpm seed:demo`), not the shop's figures.

## Architecture

- One Cloudflare Worker: Hono API (`/api/*`, `/line/webhook`) plus a React/Vite single-page app served from the same Worker.
- Cloudflare D1 (SQLite) through Drizzle ORM, migrations in `migrations/`. Photos in R2.
- Cloudflare Access guards the back office. The LINE webhook checks the LINE signature.
- Business rules (profit, wages, stock, product codes, parsing the reader's reply) are pure functions in `src/domain/` with unit tests. Worker routes are tested against a local D1 in `tests/worker/`.
- `scripts/claude-read.ts` is the bridge for the Mac reader: `read:pending`, `read:save`, `read:save-bill`.

## Reading accuracy

Not measured yet. Every read is checked by the owner before it counts, so a wrong read costs review time, not wrong numbers. A per-line accuracy figure (lines confirmed unchanged / lines read) can be computed from the audit log once there are a few months of real use.

## Run locally

```bash
pnpm install
pnpm db:migrate:local
pnpm dev          # local DB
pnpm test
```

With demo data:

```bash
pnpm seed:demo
pnpm dev:demo
```

Secrets (`LINE_CHANNEL_SECRET`, `LINE_CHANNEL_TOKEN`, optional `GEMINI_API_KEY`) go in `.dev.vars` locally and `wrangler secret put` in production. Deploy with `pnpm run deploy`.

## Status

Live since December 2026; the shop is moving its records onto it. Real shop data never enters this repository.
