import { Hono } from 'hono'
import { appName } from '../domain/health'

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  BACKUPS: R2Bucket
}

const app = new Hono<{ Bindings: Env }>().get('/api/health', (c) =>
  c.json({ ok: true, name: appName() }),
)

export type AppType = typeof app
export default app
