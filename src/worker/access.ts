import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

const remoteSets = new Map<string, JWTVerifyGetKey>()

/** Verifies the Cf-Access-Jwt-Assertion header Cloudflare Access adds; returns the signed-in email. */
export async function verifyAccessJwt(token: string | null | undefined, opts: { team: string; aud: string; jwks?: JWTVerifyGetKey }): Promise<string> {
  if (!token) throw new Error('missing Access token')
  let jwks = opts.jwks ?? remoteSets.get(opts.team)
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${opts.team}/cdn-cgi/access/certs`))
    remoteSets.set(opts.team, jwks)
  }
  const { payload } = await jwtVerify(token, jwks, { issuer: opts.team, audience: opts.aud })
  if (typeof payload.email !== 'string') throw new Error('token has no email')
  return payload.email
}
