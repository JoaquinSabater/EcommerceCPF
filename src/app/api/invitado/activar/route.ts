import bcrypt from 'bcryptjs';
import {randomBytes} from 'node:crypto';
import {getRateLimiter,RateLimitConfigs} from '@/lib/rate-limit';
import {activateAccess,readOwnerOrder} from '@/lib/guestAccessOwner';
import {ref64,transaction} from '@/lib/waDraft';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,value:unknown={ok:false})=>Response.json(value,{status,headers:{
  'Cache-Control':'private, no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff'
}});
function throttle(id:string){
  const p=RateLimitConfigs.login;
  return !getRateLimiter().check('access163:'+id,p.maxRequests,p.windowMs,p.blockDurationMs).allowed;
}
async function payload(req:Request){
  const reader=req.body?.getReader();
  if(!reader||Number(req.headers.get('content-length'))>2048)return null;
  const blocks:Uint8Array[]=[];
  let n=0;
  for(;;){
    const part=await reader.read();
    if(part.done)break;
    if((n+=part.value.length)>2048){await reader.cancel();return null}
    blocks.push(part.value);
  }
  return JSON.parse(Buffer.concat(blocks).toString('utf8'));
}
let dummy:Promise<string>|undefined;
export async function POST(request:Request){
  if(process.env.GUEST_NOTICES_V163!=='1'||process.env.NEXT_PUBLIC_GUEST_NOTICES_V163!=='1'||
    process.env.GUEST_CART_ENABLED!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1')return reply(404);
  const origin=process.env.GUEST_CART_ORIGIN;
  if(!origin?.startsWith('https://')||request.headers.get('origin')!==origin||new URL(request.url).search||
    request.headers.get('content-type')!=='application/json'||request.headers.get('sec-fetch-site')!=='same-origin')
    return reply(403);
  let data;
  try{data=await payload(request)}catch{return reply(400)}
  if(!data||typeof data!=='object'||Array.isArray(data))return reply(400);
  const {action,cuit,password,token}=data;
  const activate=action==='activate';
  if((!activate&&action!=='status')||Object.keys(data).length!==(activate?4:3)||
    (activate&&!ref64(token))||typeof cuit!=='string'||!/^\d{11}$/.test(cuit)||
    typeof password!=='string'||password.includes('\0')||password.trim().length<12||Buffer.byteLength(password)>72)
    return reply(400);
  const ip=request.headers.get('x-real-ip')||request.headers.get('x-forwarded-for')||'local';
  if(throttle(action+':ip:'+ip)||throttle(action+':id:'+cuit))return reply(429);
  try{
    const {db}=await import('@/data/mysql');
    if(activate){
      const hash=await bcrypt.hash(password,12);
      const ok=await transaction(db,cx=>activateAccess(cx,cuit,token,hash));
      return ok?reply(200,{ok:true}):reply(403);
    }
    // Igualar el costo de autenticación para altas pendientes o inexistentes.
    dummy??=bcrypt.hash(randomBytes(24).toString('hex'),12);
    const fallback=await dummy;
    const result=await transaction(db,cx=>readOwnerOrder(cx,cuit,hash=>bcrypt.compare(password,hash||fallback)));
    return result?reply(200,result):reply(403);
  }catch{return reply(403)}
}
