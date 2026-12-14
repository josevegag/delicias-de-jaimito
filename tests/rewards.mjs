import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { rewardsConfig } from '../app/recompensas/rewards.mjs'

const key = 'sb_publishable_test_only'
const origin = server => 'http://127.0.0.1:' + server.address().port
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return origin(server)
}

test('el dominio público rechaza la base de Supabase de pruebas', () => {
  assert.equal(rewardsConfig({
    REWARDS_ENABLED: '1', REWARDS_SITE_ORIGIN: 'https://www.deliciasdejaimito.net',
    REWARDS_SUPABASE_URL: 'https://test-project.supabase.co', REWARDS_SUPABASE_PUBLISHABLE_KEY: key,
  }), null)
})

test('registro con verificación PKCE, inicio de sesión, membresía y saldo', { timeout: 55000 }, async t => {
  const user = { id: '10000000-0000-4000-8000-000000000001', email_confirmed_at: '2026-12-14T20:00:00Z' }
  const shop = { id: '20000000-0000-4000-8000-000000000001', enrollment_open: true }
  const session = { user, expires_in: 3600, access_token: 'jwt-test-only' }
  const password = randomBytes(20).toString('hex')
  let member
  let challenge
  let redirectTo
  let emailConfirmation = true
  const callbackCode = 'a19011ca-4a43-4c12-8c9b-72cd59fc0fef'
  const provider = createServer(async (req, res) => {
    function json(value, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    const u = new URL(req.url, 'http://fixture.invalid')
    if (req.headers.apikey !== key) return json({}, 401)
    if (u.pathname === '/auth/v1/settings') return json({ mailer_autoconfirm: !emailConfirmation })
    if (u.pathname === '/auth/v1/signup' || u.pathname === '/auth/v1/token') {
      let body = ''
      for await (const chunk of req) body += chunk
      const input = JSON.parse(body)
      if (u.pathname.endsWith('/signup')) {
        challenge = input.code_challenge
        redirectTo = u.searchParams.get('redirect_to')
        return json({ id: user.id })
      }
      if (u.searchParams.get('grant_type') === 'pkce') {
        const codeMatches = input.auth_code === callbackCode
        const verifierMatches = createHash('sha256').update(input.code_verifier).digest('base64url') === challenge
        return codeMatches && verifierMatches ? json(session) : json({}, 401)
      }
      return input.password === password ? json(session) : json({ error_code: 'invalid_credentials' }, 400)
    }
    if (req.headers.authorization !== 'Bearer ' + session.access_token) return json({}, 401)
    if (u.pathname.endsWith('/user')) return json(user)
    if (u.pathname.endsWith('/rewards_merchants')) {
      return json(u.searchParams.get('slug') === 'eq.delicias-jaimito' ? [shop] : [])
    }
    if (u.pathname.endsWith('/rewards_members')) {
      if (req.method === 'POST') {
        let body = ''
        for await (const chunk of req) body += chunk
        const record = JSON.parse(body)
        if (record.merchant_id !== shop.id || 'user_id' in record) return json({}, 403)
        member = { display_name: record.display_name, id: '30000000-0000-4000-8000-000000000001', member_number: 'ABCDEF123456' }
        res.writeHead(201).end()
        return
      }
      if (u.searchParams.get('merchant_id') !== 'eq.' + shop.id || u.searchParams.get('user_id') !== 'eq.' + user.id) return json({}, 403)
      return json(member ? [member] : [])
    }
    if (u.pathname.endsWith('/rewards_member_balances')) return json([{ points: 25 }])
    if (u.pathname.endsWith('/rewards_movements')) return json([{ kind: 'purchase', external_ref: 'test', points_delta: 25, recorded_at: '2026-12-14T20:00:00Z' }])
    return json({}, 404)
  })
  const fixtureApi = await listen(provider)
  t.after(() => new Promise(resolve => provider.close(resolve)))
  const reservation = createServer()
  const website = await listen(reservation)
  const { port } = reservation.address()
  await new Promise(resolve => reservation.close(resolve))
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', REWARDS_ENABLED: '1', REWARDS_SIGNUP_ENABLED: '1',
      REWARDS_SITE_ORIGIN: website, REWARDS_SUPABASE_URL: fixtureApi, REWARDS_SUPABASE_PUBLISHABLE_KEY: key },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  for (const stream of [app.stdout, app.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-2000) })
  t.after(async () => {
    if (app.exitCode !== null || app.signalCode !== null) return
    const exited = once(app, 'exit')
    app.kill()
    await exited
  })

  const get = (path, cookie) => fetch(website + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} })
  const post = (action, body, cookie, source = website) => fetch(website + '/recompensas/' + action, {
    method: 'POST', body: new URLSearchParams(body), redirect: 'manual',
    headers: { Origin: source, ...(cookie ? { Cookie: cookie } : {}) },
  })
  const form = { email: 'cliente@example.invalid', password, lang: 'en' }
  const limit = Date.now() + 30000
  let first
  while (Date.now() < limit && app.exitCode === null) {
    try {
      first = await get('/')
      break
    } catch {
      await delay(300)
    }
  }
  assert.equal(first?.status, 200, output)
  assert.match(await first.text(), /href="\/recompensas"/)
  assert.equal((await post('registro', form, '', 'https://otro.example')).status, 403)

  emailConfirmation = false
  const unverifiedProvider = await post('registro', form)
  assert.match(unverifiedProvider.headers.get('location'), /estado=servicio/)
  assert.equal(challenge, undefined)
  emailConfirmation = true
  const registered = await post('registro', form)
  assert.equal(registered.status, 303)
  assert.match(registered.headers.get('location'), /estado=correo/)
  assert.equal(redirectTo, website + '/recompensas/confirmar')
  const pending = registered.headers.get('set-cookie')
  assert.match(pending, /tm_jaimito_verify=.*HttpOnly/i)
  assert.doesNotMatch(pending, /tm_jaimito_session=/)
  const outsideBrowser = await get('/recompensas/confirmar?code=' + callbackCode)
  assert.match(outsideBrowser.headers.get('location'), /estado=confirmacion/)
  const confirm = await get('/recompensas/confirmar?code=' + callbackCode, pending.split(';', 1)[0])
  assert.match(confirm.headers.get('location'), /estado=confirmado/)
  const auth = confirm.headers.getSetCookie().find(value => value.startsWith('tm_jaimito_session='))
  assert.match(auth, /HttpOnly/i)
  const browser = auth.split(';', 1)[0]
  const welcome = await get('/recompensas?lang=en', browser)
  assert.match(await welcome.text(), /Complete your membership/)
  assert.equal((await post('afiliar', { name: 'Socio de prueba', lang: 'en' }, browser)).status, 303)
  const account = await get('/recompensas?lang=en', browser)
  const view = await account.text()
  assert.match(view, /Socio de prueba/)
  assert.match(view, /<strong>25<\/strong>/)
  assert.match(view, /Purchase/)
  assert.match((await post('salir', { lang: 'en' }, browser)).headers.get('set-cookie'), /Max-Age=0/)
  const wrong = await post('entrar', { ...form, password: password + 'x' })
  assert.match(wrong.headers.get('location'), /estado=acceso/)
  assert.ok(!wrong.headers.has('set-cookie'))
  assert.match((await post('entrar', form)).headers.get('set-cookie'), /tm_jaimito_session=/)
})
