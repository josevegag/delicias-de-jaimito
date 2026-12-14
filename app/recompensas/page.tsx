import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, Gift } from 'lucide-react'
import { authCookie, language, portalPath, rewardsConfig, rewardsGateway, RewardsError } from './rewards.mjs'
import styles from './rewards.module.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Recompensas | Las Delicias de Jaimito', robots: { index: false, follow: false } }

type Query = Promise<{ lang?: string | string[], estado?: string | string[] }>
type Movement = { kind: string; external_ref: string; points_delta: number; recorded_at: string }
type Account = { signedIn: boolean; enrollment?: boolean; member?: { display_name: string; member_number: string }; points?: number; history?: Movement[] }
const actions = '/recompensas/'

export default async function RewardsPage({ searchParams }: { searchParams: Query }) {
  const config = rewardsConfig()
  if (!config) notFound()
  const query = await searchParams
  const lang = language(query.lang)
  const l = (es: string, en: string) => lang === 'en' ? en : es
  let account: Account = { signedIn: false }
  let unavailable = false
  const cookie = (await cookies()).get(authCookie)?.value
  if (cookie) {
    try {
      account = await rewardsGateway(config).profile(cookie)
    } catch (error) {
      unavailable = !(error instanceof RewardsError && error.status === 401)
    }
  }
  const notice: Record<string, string> = {
    correo: l('Revisa tu correo para confirmar tu cuenta. Abre el enlace en este mismo navegador.', 'Check your email to confirm your account. Open the link in this browser.'),
    confirmado: l('Correo confirmado. Completa tu membresía para ver tus recompensas.', 'Email confirmed. Complete your membership to see your rewards.'),
    confirmacion: l('Abre el enlace en el navegador donde te registraste. Si venció, solicita un registro nuevo.', 'Open the link in the browser where you signed up. If it expired, start registration again.'),
    acceso: l('Revisa tu correo, contraseña y la confirmación de tu cuenta.', 'Check your email, password, and account confirmation.'),
    formulario: l('Revisa los datos del formulario.', 'Check the information in the form.'),
    sesion: l('Inicia sesión para continuar.', 'Sign in to continue.'),
    cerrado: l('El registro todavía no está disponible.', 'Registration is not available yet.'),
    servicio: l('El servicio de recompensas no está disponible en este momento.', 'Rewards are temporarily unavailable.'),
    espera: l('Intenta de nuevo en unos minutos.', 'Try again in a few minutes.'),
  }
  const status = unavailable ? 'servicio' : typeof query.estado === 'string' ? query.estado : ''
  const number = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US')
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-US', { dateStyle: 'medium', timeZone: 'America/New_York' })
  function credentialsForm(create: boolean) {
    return <form className={styles.panel} action={actions + (create ? 'registro' : 'entrar')} method="post">
      <h2>{create ? l('Crear mi cuenta', 'Create an account') : l('Iniciar sesión', 'Sign in')}</h2>
      <input type="hidden" name="lang" value={lang}/>
      <label>{l('Correo electrónico', 'Email address')}
        <input required type="email" maxLength={254} name="email" autoComplete="username"/>
      </label>
      <label>{l('Contraseña', 'Password')}
        <input required type="password" minLength={create ? 12 : undefined} maxLength={72} name="password" autoComplete={create ? 'new-password' : 'current-password'}/>
      </label>
      {create && <p className={styles.muted}>{l('Usa al menos 12 caracteres. Te enviaremos un correo de confirmación.', 'Use at least 12 characters. We’ll email you a confirmation link.')}</p>}
      <button className={create ? 'pill red' : 'pill dark'}>{create ? l('Registrarme', 'Sign up') : l('Entrar', 'Sign in')} <ArrowRight size={17}/></button>
    </form>
  }
  return <main lang={lang} className={styles.root}>
    <header className={styles.header}>
      <div className="wrap">
        <a href="/"><ArrowLeft size={18}/> {l('Volver al restaurante', 'Back to the restaurant')}</a>
        <a href={portalPath(lang === 'en' ? 'es' : 'en')} hrefLang={lang === 'en' ? 'es' : 'en'}>{l('English', 'Español')}</a>
      </div>
    </header>
    <div className={styles.shell}>
      <div className={styles.hero}>
        <Gift size={32} aria-hidden="true"/>
        <div><h1>{l('Mis recompensas', 'My rewards')}</h1>
          <p>{l('Tu cuenta de Las Delicias de Jaimito', 'Your Las Delicias de Jaimito account')}</p></div>
      </div>
      {status && Object.hasOwn(notice, status) && <p className={styles.notice} role={status === 'correo' || status === 'confirmado' ? 'status' : 'alert'}>{notice[status]}</p>}
      {!unavailable && !account.signedIn && <div className={styles.forms}>{credentialsForm(false)}{config.signup && credentialsForm(true)}</div>}
      {account.signedIn && !account.member && (account.enrollment
        ? <form action={actions + 'afiliar'} method="post" className={styles.panel}>
          <h2>{l('Completa tu membresía', 'Complete your membership')}</h2>
          <input type="hidden" name="lang" value={lang}/>
          <label>{l('Nombre o alias', 'Name or nickname')}<input required name="name" maxLength={40} autoComplete="nickname"/></label>
          <button className="pill red">{l('Activar mis recompensas', 'Activate my rewards')}</button>
        </form>
        : <p className={styles.notice}>{l('Tu cuenta aún no tiene una membresía activa en este restaurante.', 'Your account does not have an active membership at this restaurant.')}</p>)}
      {account.member && <div className={styles.dashboard}>
        <section className={styles.balance}>
          <div><h2>{l('Hola, ', 'Hello, ')}{account.member.display_name}</h2>
            <p>{l('Número de socio', 'Member number')} <code>{account.member.member_number}</code></p></div>
          <div className={styles.points}><strong>{number.format(account.points ?? 0)}</strong> {l('puntos', 'points')}</div>
        </section>
        <section className={styles.panel}><h2>{l('Actividad reciente', 'Recent activity')}</h2>
          {account.history?.length ? <ul className={styles.activity}>{account.history.map((row, index) => {
            const kind = row.kind === 'purchase' ? l('Compra', 'Purchase') : row.kind === 'redemption' ? l('Canje', 'Redemption') : l('Ajuste', 'Adjustment')
            return <li key={row.recorded_at + index}><span>{kind} · {date.format(new Date(row.recorded_at))}</span><strong>{row.points_delta > 0 ? '+' : ''}{number.format(row.points_delta)}</strong></li>
          })}</ul> : <p className={styles.muted}>{l('Todavía no hay movimientos.', 'No activity yet.')}</p>}</section>
      </div>}
      {(account.signedIn || unavailable) && <form action={actions + 'salir'} method="post" className={styles.logout}>
        <input type="hidden" name="lang" value={lang}/><button className="pill dark">{l('Cerrar sesión', 'Sign out')}</button>
      </form>}
    </div>
  </main>
}
