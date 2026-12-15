# Souvenir Keeps

Back-office system for a small souvenir kiosk in Phuket, Thailand.

## The problem

- One staff member writes each day's sales in a notebook and sends photos over LINE every evening.
- The owner reads the handwriting and builds the monthly profit and loss report by hand.
- There is no product cost, stock or sales-by-product data to make decisions with.

## What it does

Staff keep working the same way, but send to the shop's LINE Official Account. An AI reads the photos and text into structured sales lines, matches them to product codes, and asks the staff member (with buttons) whenever it is not sure. The owner reviews and confirms each day in a web back office, which produces daily sales, monthly profit and loss, product costs and stock.

## Architecture

A single Cloudflare Worker: a Hono API (`/api/*`, `/line/webhook`) and a React single-page app served as static assets from the same Worker. Data lives in Cloudflare D1 (SQLite, via Drizzle ORM), photos in R2. Business rules live in `src/domain/` as pure functions with unit tests.

## Status

In development.

## Run locally

```bash
pnpm install
pnpm dev
pnpm test
```
