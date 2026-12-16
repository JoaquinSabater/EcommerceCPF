import type {NextRequest} from 'next/server';
import {createHmac} from 'node:crypto';
import {verifyAuth,isAdmin} from './auth';
import {accountEnabled,activeAccount} from './guestSession';
import {reviewGuest,confirmGuest,GuestIssue} from './guestOrder';
import {db} from '@/data/mysql';
import {erpAccount,erpMode,ErpIssue,replicaMode} from './erp168';
import {guestDifferences} from './guestDifferences';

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
  try {
    const viaErp=erpMode();
    const modern=accountEnabled();
    const legacy=modern?null:verifyAuth(req);
    const account=modern?await activeAccount(db,req,key):null;
    const user=account??(legacy?.authenticated&&legacy.user?.authenticatedByPassword===true?legacy.user:null);
    if(!user)return response(401,{code:'LOGIN'});
    if((legacy?.user&&isAdmin(legacy.user))||!Number.isSafeInteger(user.id)||user.id<1||req.cookies.has('prospecto_token'))
      return response(403,{code:'ACCOUNT'});
    const body=await read(req);
    const policy={key:createHmac('sha256',key).update('cpf/guest-checkout/v1:'+origin).digest(),
      first:minimum(process.env.GUEST_FIRST_MIN_CENTS),repeat:minimum(process.env.GUEST_REPEAT_MIN_CENTS)};
    if(policy.first!==20000 || policy.repeat!==0) throw new GuestIssue('CHECK');
    if(viaErp){
      if(!account)return response(403,{code:'ACCOUNT'});
      const replica=replicaMode();
      const fields=checkout?['cartId','items','proof','expires']:['cartId','items','previousCents'];
      if(replica)fields.push(checkout?'accepted':'action');
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!fields.includes(k))||
         !fields.every(k=>k==='previousCents'||k==='action'||Object.hasOwn(body,k)))throw new GuestIssue('INVALID');
      const input={channel:'web' as const,customerId:account.id,cartId:body.cartId,items:body.items};
      const beforeConfirm=async()=>{
          const live=await activeAccount(db,req,key);
          if(!live||live.id!==account.id||live.account!==account.account)throw new ErpIssue('ACCOUNT',403);
      };
      if(replica){
        if(checkout?body.accepted!==true:('action' in body&&(body.action!=='recover'||'previousCents' in body)))
          throw new GuestIssue('INVALID');
        const {replicaAccount}=await import('./erpReplica1610');
        const operation=checkout?{...input,action:'confirm' as const,accepted:true,proof:body.proof,expires:body.expires}:
          {...input,action:body.action==='recover'?'recover' as const:'review' as const,previousCents:body.previousCents};
        return response(200,await replicaAccount(operation,{...policy,beforeConfirm,req}));
      }
      if(checkout){
        return response(200,await erpAccount({...input,action:'confirm',proof:body.proof,expires:body.expires},{...policy,beforeConfirm}));
      }
      const result=await erpAccount({...input,action:'review',previousCents:body.previousCents},policy);
      return response(200,'orderId' in result?result:{...result,canConfirm:result.canConfirm&&process.env.GUEST_CART_CHECKOUT==='1'});
    }
    if(checkout)return response(200,await confirmGuest(user.id,body,policy,account?async cx=>{
      const live=await activeAccount(cx,req,key,true);
      if(!live||live.id!==account.id||live.account!==account.account)throw new GuestIssue('ACCOUNT');
    }:undefined));
    const canConfirm=process.env.GUEST_CART_CHECKOUT==='1';
    const compare=process.env.GUEST_CATALOG_V154==='1'&&body&&Object.hasOwn(body,'previousCents');
    if(!compare)return response(200,{...await reviewGuest(db,user.id,body,policy),canConfirm});

    // Presupuesto visto en la grilla. Se usa solo para comparar, nunca para
    // calcular, firmar o confirmar un pedido. El cierre conserva su contrato.
    const {previousCents,...selection}=body;
    const valid=Array.isArray(previousCents)&&Array.isArray(selection.items)&&
      previousCents.length===selection.items.length&&
      previousCents.every(c=>Number.isSafeInteger(c)&&c>0&&c<=2147483647);
    let result;
    try {
      // Prioridad al acuse anterior incluso si se agotó un artículo entretanto.
      result=await reviewGuest(db,user.id,selection,policy);
    } catch(reason) {
      if(!valid||!(reason instanceof GuestIssue)||!['CHECK','CHANGED'].includes(reason.code))throw reason;
      // La validación normal detiene el cierre al primer problema. Explicar
      // todos los códigos afectados solo si siguen vigentes la cuenta y lista.
      const lines=selection.items.map((l:{sku:string;cantidad:number},i:number)=>({...l,unitCents:previousCents[i]}));
      const differences=await guestDifferences(db,user.id,lines).catch(()=>[]);
      if(differences.length)return response(409,{code:'DIFFERENCES',differences});
      throw reason;
    }
    if(!('orderId' in result)){
      if(!valid)throw new GuestIssue('INVALID');
      // Comparar con el mismo cálculo firmado, sin una segunda lectura ni
      // posibilidad de mezclar ediciones de precios durante la revisión.
      const differences=result.lines.flatMap((l,i)=>previousCents[i]===l.cents?[]:
        [{sku:l.sku,kind:'price',unitCents:l.cents}]);
      if(differences.length)return response(409,{code:'DIFFERENCES',differences});
    }
    return response(200,{...result,canConfirm});
  } catch(e) {
    if(e instanceof ErpIssue)return response(e.status,{code:e.code,differences:e.differences});
    if(e instanceof GuestIssue) return response(e.code==='ACCOUNT'?403:e.code==='INVALID'?400:409,{code:e.code,sku:e.sku});
    return response(503,{code:'UNAVAILABLE'});
  }
}
