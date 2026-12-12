import {settings,verified} from '../../payments'
export async function GET(){
  const c=settings()
  let active=false
  try { active=!!c && !!(await verified(c)) } catch { /* Keep manual orders available. */ }
  return Response.json({active,test:active && !c?.live},{headers:{'Cache-Control':'no-store'}})
}
