import {checkoutFields,quote,settings,verified} from '../../payments'
export async function POST(req:Request){
  const c=settings()
  const unavailable=()=>Response.json({error:'unavailable'},{status:503})
  if(!c)return unavailable()
  if(req.headers.get('origin')!==c.site || !req.headers.get('content-type')?.startsWith('application/json'))
    return new Response(null,{status:403})
  let order, id
  try {
    const raw=await req.text()
    if(raw.length>2048)throw new Error()
    const data=JSON.parse(raw)
    if(typeof data.id!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.id) ||
      data.method!=='pickup' || Object.keys(data).sort().join(',')!=='cart,id,method')throw new Error()
    id=data.id
    order=quote(data.cart)
  } catch {return Response.json({error:'invalid'},{status:400})}
  try {
    if(!await verified(c))return unavailable()
    const session=await c.client.checkout.sessions.create(checkoutFields(c,order,id),{
      stripeAccount:c.account,idempotencyKey:'jaimito:'+id})
    if(!session.url || new URL(session.url).origin!=='https://checkout.stripe.com')return unavailable()
    return Response.json({url:session.url})
  }catch{return unavailable()}
}
