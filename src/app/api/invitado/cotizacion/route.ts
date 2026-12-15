import {requireGuestLab} from '@/lib/guestCatalog';
import {readExchange} from '@/lib/guestExchange';
import {getRateLimiter,RateLimitConfigs} from '@/lib/rate-limit';

export const dynamic='force-dynamic';
export const runtime='nodejs';

function reply(value:unknown,status=200){
  return Response.json(value,{status,headers:{
    'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
    'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'
  }});
}

// Referencia de accesorios. El cliente no define tipo, fecha, importe ni precio.
export async function GET(req:Request){
  if(process.env.GUEST_CART_ENABLED!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1'||
     process.env.GUEST_ARS_V161!=='1'||process.env.NEXT_PUBLIC_GUEST_ARS_V161!=='1'||
     process.env.GUEST_SHOW_PRICES!=='1')return reply({rateCents:null},404);
  if(new URL(req.url).search)return reply({rateCents:null},400);
  const ip=req.headers.get('x-forwarded-for')||req.headers.get('x-real-ip')||'unknown';
  const policy=RateLimitConfigs.api;
  if(!getRateLimiter().check('guest-exchange:'+ip,policy.maxRequests,policy.windowMs).allowed)
    return reply({rateCents:null},429);
  try{
    const {db}=await import('@/data/mysql');
    const connection=await db.getConnection();
    try{
      await requireGuestLab(connection);
      return reply(await readExchange(connection)??{rateCents:null});
    }finally{connection.release()}
  }catch{return reply({rateCents:null},503)}
}
