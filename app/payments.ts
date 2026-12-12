// Server only. Each deployment is pinned to one reviewed platform, merchant and storefront.
import Stripe from 'stripe'
import { createHash, createHmac } from 'node:crypto'
import { commission, phone, summary } from './orders'

export const storeId = 'jaimito-howe-25'
const origin = 'https://www.deliciasdejaimito.net'
export function settings() {
  const { JAIMITO_MODE: mode, STRIPE_SECRET_KEY: key, STRIPE_CONNECTED_ACCOUNT: account,
    STRIPE_PLATFORM_ACCOUNT: platform, STRIPE_CONNECT_WEBHOOK_SECRET: secret,
    JAIMITO_ORDER_ENDPOINT: endpoint, JAIMITO_ORDER_SIGNING_KEY: signing,
    JAIMITO_TAX_RATE_ID: tax, JAIMITO_PAYOUT_FINGERPRINT: fingerprint } = process.env
  const live = mode === 'live'
  if ((!live && mode !== 'test') || !account?.match(/^acct_[a-zA-Z0-9]+$/) ||
    !platform?.match(/^acct_[a-zA-Z0-9]+$/) || account === platform ||
    !key?.startsWith(live ? 'sk_live_' : 'sk_test_') || !secret?.startsWith('whsec_') ||
    !endpoint?.startsWith('https://') || !signing || signing.length < 32 ||
    !tax?.match(/^txr_[a-zA-Z0-9]+$/) || !fingerprint || (live && process.env.VERCEL_ENV !== 'production') ||
    (!live && process.env.VERCEL_ENV === 'production')) return null
  const site = live ? origin : process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'http://localhost:3000'
  return {live,account,platform,secret,endpoint,signing,tax,site,fingerprint,
    client:new Stripe(key,{maxNetworkRetries:1,timeout:8000})}
}
type Config = NonNullable<ReturnType<typeof settings>>
export async function verified(c:Config) {
  const [owner, seller, tax] = await Promise.all([c.client.accounts.retrieveCurrent(),
    c.client.accounts.retrieve(c.account), c.client.taxRates.retrieve(c.tax,{},{stripeAccount:c.account})])
  const bank = seller.external_accounts?.data.find(x=>x.object==='bank_account' && x.currency==='usd' && x.default_for_currency)
  return owner.id===c.platform && seller.id===c.account && seller.country==='US' &&
    seller.business_type==='company' && seller.charges_enabled && seller.payouts_enabled &&
    seller.capabilities?.card_payments==='active' && seller.details_submitted &&
    !seller.requirements?.currently_due?.length && !seller.requirements?.disabled_reason &&
    bank?.object==='bank_account' && bank.fingerprint===c.fingerprint &&
    !['verification_failed','errored'].includes(bank.status) &&
    tax.active && !tax.inclusive && tax.livemode===c.live
}
export function quote(input:unknown) {
  const order=summary(input)
  if (order.subtotal <= commission || order.subtotal > 100000 || !order.lines.length) throw new Error('Invalid total')
  const items = order.lines.map(i=>[i.id,i.qty,i.price])
  const digest=createHash('sha256').update(JSON.stringify(items)).digest('hex')
  return {...order,digest}
}
export function checkoutFields(c:Config, order: ReturnType<typeof quote>, id:string): Stripe.Checkout.SessionCreateParams {
  const metadata={store:storeId, order:id, catalog:order.digest}
  return {
    mode:'payment', allowed_payment_method_types:['card'], client_reference_id:id, metadata,
    phone_number_collection:{enabled:true}, payment_intent_data:{application_fee_amount:commission,metadata},
    line_items:order.lines.map(i=>({quantity:i.qty, tax_rates:[c.tax],price_data:{
      currency:'usd',unit_amount:i.price,product_data:{name:i.title,metadata:{sku:i.id}}
    }})),
    custom_text:{submit:{message:'Para recoger en Las Delicias de Jaimito, 25 Howe Ave, Passaic, NJ.'}},
    success_url:c.site+'/?receipt={CHECKOUT_SESSION_ID}',cancel_url:c.site+'/?cancel=1'
  }
}
export async function paid(c:Config,id:string){
  if(!/^cs_(live|test)_[a-zA-Z0-9]+$/.test(id))return null
  const request={stripeAccount:c.account}
  const s=await c.client.checkout.sessions.retrieve(id,{expand:['payment_intent','payment_intent.latest_charge']},request)
  const p=s.payment_intent
  if(s.metadata?.store!==storeId || !s.client_reference_id || s.metadata.order!==s.client_reference_id ||
    s.livemode!==c.live || s.currency!=='usd' || s.mode!=='payment' || s.payment_status!=='paid' ||
    !p || typeof p==='string' || p.status!=='succeeded' || p.amount_received!==s.amount_total ||
    p.currency!=='usd' || p.application_fee_amount!==commission || p.metadata.store!==storeId ||
    p.metadata.order!==s.client_reference_id || !p.latest_charge || typeof p.latest_charge==='string' ||
    p.latest_charge.amount_refunded!==0 || p.latest_charge.disputed) return null
  const rows=await c.client.checkout.sessions.listLineItems(id,{limit:30,expand:['data.price.product']},request)
  if(rows.has_more || !rows.data.length) return null
  const items=rows.data.map(r=>{
    const product=r.price?.product
    if(!product || typeof product==='string' || product.deleted || !product.metadata.sku ||
      !r.quantity || !r.price?.unit_amount || r.currency!=='usd' || r.amount_subtotal!==r.quantity*r.price.unit_amount)
      throw new Error('Invalid line item')
    return {id:product.metadata.sku,title:product.name,qty:r.quantity,price:r.price.unit_amount}
  })
  const digest=createHash('sha256').update(JSON.stringify(items.sort((a,b)=>a.id.localeCompare(b.id)).map(i=>[i.id,i.qty,i.price]))).digest('hex')
  if(digest!==s.metadata.catalog || digest!==p.metadata.catalog ||
    items.reduce((a,i)=>a+i.qty*i.price,0)!==s.amount_subtotal ||
    s.amount_subtotal+(s.total_details?.amount_tax??0)!==s.amount_total) return null
  return {payment:p.id,order:s.client_reference_id,items,total:s.amount_total,contact:s.customer_details?.phone,name:s.customer_details?.name}
}
// The signed receiver must atomically persist each delivery key before acknowledging it.
// An unavailable receiver causes a non-2xx response so Stripe retries the event.
export async function dispatch(c:Config, order:NonNullable<Awaited<ReturnType<typeof paid>>>) {
  const id=c.account+':'+order.payment+':paid'
  const timestamp=String(Math.floor(Date.now()/1000))
  const body=JSON.stringify({id,store:storeId,live:c.live,recipient:c.live?phone:null,
    method:'pickup',currency:'usd',status:'paid',...order})
  const signature=createHmac('sha256',c.signing).update(timestamp+'.'+body).digest('hex')
  const res=await fetch(c.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json','Idempotency-Key':id,'X-Timestamp':timestamp,'X-Signature':signature},body})
  if(!res.ok || (await res.json()).accepted!==id) throw new Error('Unacknowledged order')
}
