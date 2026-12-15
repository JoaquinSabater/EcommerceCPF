import type {NextRequest} from 'next/server';
import {createHmac} from 'node:crypto';
import {verifyAuth,isAdmin} from './auth';
import {reviewGuest,confirmGuest,GuestIssue} from './guestOrder';
import {db} from '@/data/mysql';

const response=(status:number,data:unknown)=>Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'
}});
async function read(req:NextRequest) {
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json' ||
     !req.body || Number(req.headers.get('content-length'))>24576) throw new GuestIssue('INVALID');
  const reader=req.body.getReader();
  const chunks=[];
  let size=0;
  try {
    for(;;){
      const part=await reader.read();
      if(part.done) break;
      size+=part.value.byteLength;
      if(size>24576){await reader.cancel();throw new GuestIssue('INVALID');}
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { throw new GuestIssue('INVALID'); }
  finally { reader.releaseLock(); }
}
function minimum(setting:string|undefined){
  if(!setting || !/^(0|[1-9]\d{0,9})$/.test(setting)) throw new GuestIssue('CHECK');
  return Number(setting);
}
export async function handleGuest(req:NextRequest,checkout:boolean){
  if(process.env.NEXT_PUBLIC_GUEST_CART!=='1' || process.env.GUEST_CART_ENABLED!=='1' ||
     (checkout && process.env.GUEST_CART_CHECKOUT!=='1')) return response(404,{code:'OFF'});
  const origin=process.env.GUEST_CART_ORIGIN;
  const key=process.env.JWT_SECRET;
  if(!origin || !origin.startsWith('https://') || !key || key.length<32) return response(503,{code:'OFF'});
  if(req.method!=='POST'||req.headers.get('origin')!==origin||
     (req.headers.has('sec-fetch-site')&&req.headers.get('sec-fetch-site')!=='same-origin')) return response(403,{code:'ORIGIN'});
  const {authenticated,user}=verifyAuth(req);
  if(!authenticated || !user || user.authenticatedByPassword!==true) return response(401,{code:'LOGIN'});
  if(isAdmin(user) || !Number.isSafeInteger(user.id) || user.id<1 || req.cookies.has('prospecto_token'))
    return response(403,{code:'ACCOUNT'});
  try {
    const body=await read(req);
    const policy={key:createHmac('sha256',key).update('cpf/guest-checkout/v1:'+origin).digest(),
      first:minimum(process.env.GUEST_FIRST_MIN_CENTS),repeat:minimum(process.env.GUEST_REPEAT_MIN_CENTS)};
    if(policy.first!==20000 || policy.repeat!==0) throw new GuestIssue('CHECK');
    return response(200,checkout?await confirmGuest(user.id,body,policy):
      {...await reviewGuest(db,user.id,body,policy),canConfirm:process.env.GUEST_CART_CHECKOUT==='1'});
  } catch(e) {
    if(e instanceof GuestIssue) return response(e.code==='ACCOUNT'?403:e.code==='INVALID'?400:409,{code:e.code,sku:e.sku});
    return response(503,{code:'UNAVAILABLE'});
  }
}
