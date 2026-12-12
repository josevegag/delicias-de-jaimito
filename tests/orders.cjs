const test = require('node:test')
const assert = require('node:assert/strict')
const { quote, checkoutFields, verified, paid, dispatch } = require('../.order-test/payments.js')
const { inventory, requestLink } = require('../.order-test/orders.js')
const { POST: hook } = require('../.order-test/api/webhook/route.js')
const { POST: post } = require('../.order-test/api/checkout/route.js')
const Stripe = require('stripe')
const id = '11111111-1111-4111-8111-111111111111'
const config={live:false,account:'acct_merchant',platform:'acct_platform',tax:'txr_test',fingerprint:'test',site:'http://localhost:3000'}
const basket={'tacos-20':2,'aguas-2':1}
const order=quote(basket)
const request=checkoutFields(config,order,id)
test('Catalog IDs are unique and only valid items may enter a checkout',()=>{
  assert.equal(new Set(inventory.map(i=>i.id)).size,206)
  for (const bad of [{},null,[],{'x':1},{'tacos-20':0},{'tacos-20':99},{'tacos-20':-1},{'tacos-20':'1'},{'tacos-20':0.5},{'bebidas-0':1}])
    assert.throws(()=>quote(bad))
})
test('One 200 cent fee, quantities priced in cents, pickup only',()=>{
  assert.equal(order.subtotal,3795)
  assert.equal(request.payment_intent_data.application_fee_amount,200)
  assert.equal(request.line_items.reduce((n,i)=>n+i.price_data.unit_amount*i.quantity,0),3795)
  assert.equal(request.line_items[0].price_data.currency,'usd')
  assert.equal(checkoutFields(config,quote({'tacos-20':1}),id).payment_intent_data.application_fee_amount,200)
  assert.equal(checkoutFields(config,quote({'tacos-20':10}),id).payment_intent_data.application_fee_amount,200)
})
test('WhatsApp orders always go to the correct store and remain unpaid',()=>{
  const link=new URL(requestLink(basket,true,'Test address','Sin cebolla'))
  assert.equal(link.pathname,'/12017573351')
  assert.match(link.searchParams.get('text'),/SIN PAGAR/)
  assert.match(link.searchParams.get('text'),/\$37\.95/)
})
test('Disabled payouts, wrong platform or different bank cannot go live',async()=>{
  const seller={id:config.account,country:'US',charges_enabled:true,payouts_enabled:true,business_type:'company',
    capabilities:{card_payments:'active'},details_submitted:true,
    external_accounts:{data:[{object:'bank_account',currency:'usd',default_for_currency:true,fingerprint:'test'}]}}
  const c={...config,client:{accounts:{retrieveCurrent:async()=>({id:config.platform}),retrieve:async()=>seller},
    taxRates:{retrieve:async()=>({active:true,inclusive:false,livemode:false})}}}
  assert.equal(await verified(c),true)
  assert.equal(await verified({...c,fingerprint:'other'}),false)
  assert.equal(await verified({...c,platform:'other'}),false)
  seller.payouts_enabled=false
  assert.equal(await verified(c),false)
})
test('Payment confirmation requires a matching, paid, undisputed direct charge',async()=>{
  const pi={metadata:request.metadata,currency:'usd',status:'succeeded',amount_received:4046,id:'pi_test',application_fee_amount:200,latest_charge:{amount_refunded:0,disputed:false}}
  const session={metadata:request.metadata,client_reference_id:id,livemode:false,currency:'usd',mode:'payment',payment_status:'paid',payment_intent:pi,amount_subtotal:3795,amount_total:4046,total_details:{amount_tax:251}}
  const rows=request.line_items.map(i=>({price:{product:i.price_data.product_data,unit_amount:i.price_data.unit_amount},quantity:i.quantity,currency:'usd',amount_subtotal:i.price_data.unit_amount*i.quantity}))
  const c={...config,client:{checkout:{sessions:{retrieve:async(id,o,opt)=>{assert.equal(opt.stripeAccount,config.account);return session},listLineItems:async()=>({data:rows})}}}}
  const result=await paid(c,'cs_test_sample')
  assert.equal(result.total,4046)
  pi.application_fee_amount=0;assert.equal(await paid(c,'cs_test_sample'),null)
  pi.application_fee_amount=200;session.payment_status='unpaid';assert.equal(await paid(c,'cs_test_sample'),null)
  session.payment_status='paid';pi.latest_charge.amount_refunded=500;assert.equal(await paid(c,'cs_test_sample'),null)
  pi.latest_charge.amount_refunded=0;rows[0].quantity=7;await assert.rejects(paid(c,'cs_test_sample'))
  const sent=[]
  const prior=global.fetch
  try {
    global.fetch=async (url,o)=>{const body=JSON.parse(o.body);assert.equal(body.recipient,null);sent.push(body.id);return Response.json({accepted:body.id})}
    for(let i=0;i<2;i++)await dispatch({...c,endpoint:'https://example.invalid',signing:'test'},result)
    assert.equal(sent[0],sent[1])
  }finally{global.fetch=prior}
})
test('Unsigned events, other accounts and injected browser prices are rejected',async()=>{
  const prior={...process.env}
  try {
    Object.assign(process.env,{JAIMITO_MODE:'test',STRIPE_SECRET_KEY:'sk_test_dummy',STRIPE_CONNECTED_ACCOUNT:config.account,
      STRIPE_PLATFORM_ACCOUNT:config.platform,STRIPE_CONNECT_WEBHOOK_SECRET:'whsec_dummy',JAIMITO_ORDER_ENDPOINT:'https://example.invalid',
      JAIMITO_ORDER_SIGNING_KEY:'a'.repeat(36),JAIMITO_TAX_RATE_ID:config.tax,JAIMITO_PAYOUT_FINGERPRINT:'test',VERCEL_ENV:'preview',VERCEL_URL:''})
    const payload=JSON.stringify({type:'checkout.session.completed',account:'acct_other',livemode:false,data:{object:{metadata:request.metadata}}})
    const event=signature=>new Request('https://example.invalid',{method:'POST',headers:{'stripe-signature':signature},body:payload})
    assert.equal((await hook(event('invalid'))).status,400)
    const signature=Stripe.webhooks.generateTestHeaderString({payload,secret:'whsec_dummy'})
    assert.equal((await hook(event(signature))).status,204)
    const res=await post(new Request('https://example.invalid',{method:'POST',headers:{origin:config.site,'content-type':'application/json'},body:JSON.stringify({id,cart:basket,method:'pickup',price:1})}))
    assert.equal(res.status,400)
  }finally{process.env=prior}
})
