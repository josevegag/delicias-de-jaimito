import { NextResponse, type NextRequest } from 'next/server'
import {
  authCookie, signupCookie, cookieOptions, language, portalPath, rewardsConfig, rewardsGateway, RewardsError,
} from '../rewards.mjs'

export const runtime = 'nodejs'
type Context = { params: Promise<{ action: string }> }
type Config = NonNullable<ReturnType<typeof rewardsConfig>>

function back(config: Config, lang: string, notice?: string) {
  const response = NextResponse.redirect(new URL(portalPath(lang, notice), config.site), 303)
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}

async function formData(request: NextRequest) {
  const type = request.headers.get('content-type') || ''
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(type)
      || Number(request.headers.get('content-length') || 0) > 4096) {
    throw new RewardsError(400, 'invalid_form')
  }
  const body = await request.text()
  if (Buffer.byteLength(body) > 4096) throw new RewardsError(400, 'invalid_form')
  return new URLSearchParams(body)
}

function noticeFor(error: unknown, action: string) {
  if (!(error instanceof RewardsError)) return 'servicio'
  if (error.code === 'invalid_form') return 'formulario'
  if (error.code === 'confirmation_required' || error.code === 'email_address_not_authorized') return 'servicio'
  if (error.code === 'weak_password') return 'formulario'
  if (error.code === 'closed') return 'cerrado'
  if (error.status === 429) return 'espera'
  if (error.status >= 500) return 'servicio'
  if (action === 'entrar') return 'acceso'
  if (action === 'registro') return 'correo'
  return 'sesion'
}

export async function POST(request: NextRequest, context: Context) {
  const config = rewardsConfig()
  if (!config) return new NextResponse(null, { status: 404 })
  if (request.headers.get('origin') !== config.site) return new NextResponse(null, { status: 403 })
  const { action } = await context.params
  if (!['entrar', 'registro', 'afiliar', 'salir'].includes(action)) return new NextResponse(null, { status: 404 })
  const api = rewardsGateway(config)
  let lang = 'es'
  try {
    const form = await formData(request)
    lang = language(form.get('lang'))
    if (action === 'salir') {
      const response = back(config, lang)
      response.cookies.set(authCookie, '', cookieOptions(config, 0))
      response.cookies.set(signupCookie, '', cookieOptions(config, 0))
      return response
    }
    if (action === 'registro') {
      const verifier = await api.startSignup(form.get('email'), form.get('password'))
      const response = back(config, lang, 'correo')
      response.cookies.set(signupCookie, verifier + '.' + lang, cookieOptions(config, 86400))
      return response
    }
    if (action === 'entrar') {
      const session = await api.signIn(form.get('email'), form.get('password'))
      const response = back(config, lang)
      response.cookies.set(authCookie, session.token, cookieOptions(config, session.maxAge))
      response.cookies.set(signupCookie, '', cookieOptions(config, 0))
      return response
    }
    const token = request.cookies.get(authCookie)?.value
    if (!token) return back(config, lang, 'sesion')
    await api.enroll(token, form.get('name'))
    return back(config, lang)
  } catch (error) {
    return back(config, lang, noticeFor(error, action))
  }
}

export async function GET(request: NextRequest, context: Context) {
  const config = rewardsConfig()
  if (!config || (await context.params).action !== 'confirmar') return new NextResponse(null, { status: 404 })
  const [verifier, languageHint] = (request.cookies.get(signupCookie)?.value || '').split('.')
  const lang = language(languageHint)
  try {
    const session = await rewardsGateway(config).finishSignup(request.nextUrl.searchParams.get('code'), verifier)
    const response = back(config, lang, 'confirmado')
    response.cookies.set(authCookie, session.token, cookieOptions(config, session.maxAge))
    response.cookies.set(signupCookie, '', cookieOptions(config, 0))
    return response
  } catch {
    return back(config, lang, 'confirmacion')
  }
}
