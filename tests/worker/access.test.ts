import { SELF } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { app } from '@/worker/index'
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose'
import { describe, expect, it } from 'vitest'
import { verifyAccessJwt } from '@/worker/access'

const team = 'https://shop.cloudflareaccess.com'
const aud = 'test-aud'

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
  const jwks = createLocalJWKSet({ keys: [jwk] })
  const sign = (claims: { aud?: string; iss?: string; email?: string; exp?: string }) =>
    new SignJWT({ email: claims.email ?? 'owner@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(claims.iss ?? team)
      .setAudience(claims.aud ?? aud)
      .setIssuedAt()
      .setExpirationTime(claims.exp ?? '1h')
      .sign(privateKey)
  return { jwks, sign }
}

describe('verifyAccessJwt', () => {
  it('accepts a valid token and returns the email', async () => {
    const { jwks, sign } = await setup()
    expect(await verifyAccessJwt(await sign({}), { team, aud, jwks })).toBe('owner@example.com')
  })

  it('rejects wrong audience, wrong issuer, expired and missing tokens', async () => {
    const { jwks, sign } = await setup()
    await expect(verifyAccessJwt(await sign({ aud: 'other' }), { team, aud, jwks })).rejects.toThrow()
    await expect(verifyAccessJwt(await sign({ iss: 'https://evil.cloudflareaccess.com' }), { team, aud, jwks })).rejects.toThrow()
    await expect(verifyAccessJwt(await sign({ exp: '-1m' }), { team, aud, jwks })).rejects.toThrow()
    await expect(verifyAccessJwt(null, { team, aud, jwks })).rejects.toThrow()
  })
})

describe('API protection', () => {
  const prod = { ...env, DEV_NO_AUTH: undefined, ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined }

  it('serves no data when login is not configured', async () => {
    expect((await app.request('/api/months/2026-11', {}, prod)).status).toBe(503)
  })

  it('blocks data routes without a valid Access token', async () => {
    const configured = { ...prod, ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud }
    expect((await app.request('/api/months/2026-11', {}, configured)).status).toBe(401)
    expect((await app.request('/api/months?to=2026-11', { headers: { 'Cf-Access-Jwt-Assertion': 'garbage' } }, configured)).status).toBe(401)
  })

  it('keeps the health check public', async () => {
    expect((await SELF.fetch('https://x/api/health')).status).toBe(200)
  })
})
