import {dispatch,paid,settings,storeId} from '../../payments'
export async function POST(req:Request){
  const c=settings()
  if(!c)return new Response(null,{status:503})
  let event
  try {
    event=c.client.webhooks.constructEvent(await req.text(),req.headers.get('stripe-signature')||'',c.secret)
  } catch {return new Response(null,{status:400})}
  if(event.account!==c.account || event.livemode!==c.live ||
    (event.type!=='checkout.session.completed' && event.type!=='checkout.session.async_payment_succeeded') ||
    event.data.object.metadata?.store!==storeId)return new Response(null,{status:204})
  try{
    const order=await paid(c,event.data.object.id)
    if(!order)return new Response(null,{status:409})
    await dispatch(c,order)
    return Response.json({received:true})
  } catch {return new Response(null,{status:503})}
}
