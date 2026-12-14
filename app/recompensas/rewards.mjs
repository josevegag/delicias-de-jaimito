import { createHash, randomBytes } from 'node:crypto'

const liveOrigin = 'https://www.deliciasdejaimito.net'
const shopSlug = 'delicias-jaimito'
const accountPath = '/recompensas'
const localNames = new Set(['127.0.0.1', 'localhost', '[::1]'])
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export const authCookie = 'tm_jaimito_session'
export const signupCookie = 'tm_jaimito_verify'

function origin(value) {
  try {
    const url = new URL(value)
    return url.href === url.origin + '/' ? url : null
  } catch {
    return null
  }
}

export function rewardsConfig(env = process.env) {
  if (env.REWARDS_ENABLED !== '1') return null
  const site = origin(env.REWARDS_SITE_ORIGIN)
  const live = env.VERCEL_ENV === 'production' || site?.origin === liveOrigin
  const api = origin(live ? env.REWARDS_PRODUCTION_SUPABASE_URL : env.REWARDS_SUPABASE_URL)
  const key = env.REWARDS_SUPABASE_PUBLISHABLE_KEY || ''
  if (!site || !api || !/^sb_publishable_[\w-]+$/.test(key)) return null
  if (site.protocol !== 'https:' && !(site.protocol === 'http:' && localNames.has(site.hostname))) return null
  const hosted = api.protocol === 'https:' && /^[a-z0-9]+\.supabase\.co$/.test(api.hostname) && !api.port
  if (!hosted && !(site.protocol === 'http:' && api.protocol === 'http:' && localNames.has(api.hostname))) return null
  if (live && (site.origin !== liveOrigin || !hosted || api.origin === origin(env.REWARDS_SUPABASE_URL)?.origin)) return null
  return {
    site: site.origin, api: api.origin, key, secure: site.protocol === 'https:',
    signup: env.REWARDS_SIGNUP_ENABLED === '1',
  }
}

export const language = value => value === 'en' ? 'en' : 'es'
export function portalPath(lang, notice) {
  const query = new URLSearchParams()
  if (lang === 'en') query.set('lang', 'en')
  if (notice) query.set('estado', notice)
  return accountPath + (query.size ? '?' + query : '')
}

/**
 * @param {{secure: boolean}} config
 * @param {number} maxAge
 * @returns {{path: string, httpOnly: true, secure: boolean, sameSite: 'lax', maxAge: number}}
 */
export function cookieOptions(config, maxAge) {
  return { path: accountPath, httpOnly: true, secure: config.secure, sameSite: 'lax', maxAge }
}

export class RewardsError extends Error {
  constructor(status, code = '') {
    super('No se completó la solicitud de recompensas')
    this.status = status
    this.code = code
  }
}

function credentials(email, password, joining) {
  const cleanEmail = typeof email === 'string' ? email.trim() : ''
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
      || typeof password !== 'string' || !password || password.length > 72
      || (joining && (password.length < 12 || Buffer.byteLength(password) > 72))) throw new RewardsError(400, 'invalid_form')
  return { email: cleanEmail, password }
}

function session(data) {
  const maxAge = Math.min(3600, Math.floor(Number(data?.expires_in)))
  if (!uuid.test(data?.user?.id || '') || !data.user.email_confirmed_at
      || typeof data.access_token !== 'string' || !Number.isFinite(maxAge) || maxAge < 1) {
    throw new RewardsError(401, 'unverified_email')
  }
  return { token: data.access_token, maxAge }
}

export function rewardsGateway(config) {
  async function request(path, { accessToken, body, allowEmpty = false } = {}) {
    const headers = { apikey: config.key, Accept: 'application/json' }
    if (accessToken) headers.Authorization = 'Bearer ' + accessToken
    if (body) headers['Content-Type'] = 'application/json'
    try {
      const response = await fetch(new URL(path, config.api), {
        method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6500),
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) throw new RewardsError(response.status, data?.error_code || '')
      if (!data && !allowEmpty) throw new RewardsError(503)
      return data
    } catch (error) {
      if (error instanceof RewardsError) throw error
      throw new RewardsError(503)
    }
  }

  const rows = (table, query, accessToken) => request('/rest/v1/' + table + '?' + new URLSearchParams(query), { accessToken })

  async function startSignup(email, password) {
    if (!config.signup) throw new RewardsError(403, 'closed')
    const input = credentials(email, password, true)
    const settings = await request('/auth/v1/settings')
    if (settings.mailer_autoconfirm !== false) throw new RewardsError(503, 'confirmation_required')
    const verifier = randomBytes(48).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const redirectTo = config.site + accountPath + '/confirmar'
    const data = await request('/auth/v1/signup?' + new URLSearchParams({ redirect_to: redirectTo }), {
      body: { ...input, code_challenge: challenge, code_challenge_method: 's256' },
    })
    if (data?.access_token || data?.session) throw new RewardsError(503, 'confirmation_required')
    return verifier
  }

  async function finishSignup(code, verifier) {
    if (typeof code !== 'string' || !/^[\w-]{20,128}$/.test(code) || !/^[\w-]{64}$/.test(verifier || '')) {
      throw new RewardsError(400, 'confirmation_failed')
    }
    return session(await request('/auth/v1/token?grant_type=pkce', {
      body: { auth_code: code, code_verifier: verifier },
    }))
  }

  async function viewer(accessToken) {
    const user = await request('/auth/v1/user', { accessToken })
    if (!user?.email_confirmed_at || !uuid.test(user?.id || '')) throw new RewardsError(401)
    const [shop] = await rows('rewards_merchants', { select: 'id,enrollment_open', slug: 'eq.' + shopSlug, limit: 1 }, accessToken)
    if (!shop) return { shop, member: null }
    const filters = { merchant_id: 'eq.' + shop.id, user_id: 'eq.' + user.id }
    const [member] = await rows('rewards_members', { select: 'id,member_number,display_name', ...filters, limit: 1 }, accessToken)
    return { shop, member }
  }

  async function profile(accessToken) {
    const account = await viewer(accessToken)
    if (!account.member) return { signedIn: true, enrollment: account.shop?.enrollment_open === true }
    const filter = { merchant_id: 'eq.' + account.shop.id, member_id: 'eq.' + account.member.id }
    const [[balance], history] = await Promise.all([
      rows('rewards_member_balances', { select: 'points', ...filter, limit: 1 }, accessToken),
      rows('rewards_movements', {
        select: 'kind,external_ref,points_delta,recorded_at', ...filter,
        order: 'recorded_at.desc,id.desc', limit: 30,
      }, accessToken),
    ])
    if (!balance) throw new RewardsError(503)
    return { signedIn: true, member: account.member, points: balance.points, history }
  }

  async function enroll(accessToken, value) {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name || name.length > 40) throw new RewardsError(400, 'invalid_form')
    const account = await viewer(accessToken)
    if (account.member) return
    if (!account.shop?.enrollment_open) throw new RewardsError(403, 'closed')
    try {
      await request('/rest/v1/rewards_members', {
        accessToken, allowEmpty: true, body: { merchant_id: account.shop.id, display_name: name },
      })
    } catch (error) {
      if (error.status !== 409 || !(await viewer(accessToken)).member) throw error
    }
  }

  return {
    signIn: async (email, password) => session(await request('/auth/v1/token?grant_type=password', {
      body: credentials(email, password, false),
    })),
    startSignup, finishSignup, profile, enroll,
  }
}
