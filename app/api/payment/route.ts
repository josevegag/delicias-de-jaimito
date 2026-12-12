import {paid,settings} from '../../payments'
export async function POST(req:Request){
  const c=settings()
  if(!c || req.headers.get('origin')!==c.site)return new Response(null,{status:403})
  try{
    const {receipt}=await req.json()
    const order=await paid(c,receipt)
    return Response.json({paid:!!order,id:order?.order},{headers:{'Cache-Control':'no-store'}})
  } catch {return Response.json({paid:false},{status:400})}
}
