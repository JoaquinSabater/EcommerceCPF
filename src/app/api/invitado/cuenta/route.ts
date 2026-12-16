import type {NextRequest} from 'next/server';
import {NextResponse} from 'next/server';
import {randomBytes} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {accountEnabled,accountRow,activeAccount,age165,classicAccount,cookie165,digest,issueSession,sessionRef} from '@/lib/guestSession';
import {getRateLimiter,RateLimitConfigs} from '@/lib/rate-limit';
import {transaction} from '@/lib/waDraft';
import {requireGuestLab} from '@/lib/guestCatalog';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function reply(status:number,signedIn=false,token?:string){
  const res=NextResponse.json({signedIn},{status,headers});
  if(token!==undefined)res.cookies.set(cookie165,token,{
    httpOnly:true,secure:true,sameSite:'strict',path:'/api/invitado',maxAge:token?age165:0
  });
  return res;
}
async function payload(req:NextRequest){
  const reader=req.body?.getReader();
  if(!reader||Number(req.headers.get('content-length'))>2048)return null;
  try{
    const chunks:Uint8Array[]=[];
    let size=0;
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      if((size+=part.value.length)>2048){await reader.cancel();return null}
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch{return null}finally{reader.releaseLock()}
}
let dummy:Promise<string>|undefined;
export async function POST(req:NextRequest){
  if(!accountEnabled()||process.env.GUEST_CART_ENABLED!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1')return reply(404);
  const origin=process.env.GUEST_CART_ORIGIN,key=process.env.JWT_SECRET;
  if(!key||key.length<32||!origin?.startsWith('https://'))return reply(503);
  if(req.method!=='POST'||req.headers.get('origin')!==origin||req.headers.get('sec-fetch-site')!=='same-origin'||
    req.headers.get('content-type')!=='application/json'||new URL(req.url).search)return reply(403);
  const body=await payload(req);
  if(!body||typeof body!=='object'||Array.isArray(body))return reply(400);
  const {action,cuit,password}=body;
  const login=action==='login';
  if((!login&&action!=='status'&&action!=='logout')||Object.keys(body).length!==(login?3:1))return reply(400);
  try{
    const {db}=await import('@/data/mysql');
    if(action==='logout'){
      const ref=sessionRef(req);
      if(ref){
        await requireGuestLab(db);
        await db.execute('DELETE FROM carrito_sesion_165 WHERE huella=?',[ref]);
      }
      const res=reply(200,false,'');
      for(const name of ['auth_token','auth_user'])if(req.cookies.has(name))
        res.cookies.set(name,'',{secure:true,sameSite:'strict',path:'/',maxAge:0});
      return res;
    }
    const {replicaMode}=await import('@/lib/erp168');
    const replica=replicaMode();
    if(action==='status'){
      const account=await activeAccount(db,req,key);
      if(!account||!replica)return reply(200,!!account);
      // Este estado sólo acredita la sesión. Nunca implica que no exista un pedido.
      const {replicaSession}=await import('@/lib/erpReplica1610');
      return reply(200,await replicaSession(req,account.id));
    }
    if(typeof cuit!=='string'||cuit.length>16||!/^[\d .-]+$/.test(cuit)||
      typeof password!=='string'||!password.trim()||password.includes('\0')||Buffer.byteLength(password)>72)return reply(400);
    const document=cuit.replace(/[ .-]/g,'');
    if(!/^(?:\d{7,8}|\d{11})$/.test(document))return reply(400);
    const p=RateLimitConfigs.login;
    const ip=req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')||'local';
    for(const tag of ['ip:'+ip,'doc:'+document]){
      if(!getRateLimiter().check('cuenta165:'+digest(tag).toString('hex'),p.maxRequests,p.windowMs,p.blockDurationMs).allowed)
        return reply(429);
    }
    await requireGuestLab(db);
    const row=await accountRow(db,document);
    dummy??=bcrypt.hash(randomBytes(24).toString('hex'),12);
    const fallback=await dummy;
    const ok=await bcrypt.compare(password,row?.hash??fallback);
    const prior=classicAccount(req);
    if(!ok||!row||prior===null||req.cookies.has('prospecto_token')||(prior&&prior.id!==row.id))return reply(401);
    const token=await transaction(db,async cx=>{
      const current=await accountRow(cx,document,true);
      if(!current||current.id!==row.id||current.account!==row.account||current.hash!==row.hash)return null;
      return issueSession(cx,req,key,current);
    });
    return token?reply(200,true,token):reply(401);
  }catch{return reply(503)}
}
