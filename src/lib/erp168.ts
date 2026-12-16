// 1.6.8 · Cuentas existentes. El ERP decide y registra. La tienda conserva la
// selección, comprueba la respuesta y aplica el mínimo que aún le corresponde.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {exchange168,type Request168} from './erpTransport168';
import type {Policy as CartPolicy} from './guestOrder';
type Policy=CartPolicy&{beforeConfirm?:()=>Promise<void>};

type Difference=import('./guestDifferences').GuestDifference;
export class ErpIssue extends Error{
  constructor(readonly code:string,readonly status:number,readonly differences?:Difference[]){super(code)}
}
export function replicaMode(){
  const pair=[process.env.GUEST_REPLICA_V1610,process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610];
  if(pair.every(v=>v===undefined||v==='0'))return false;
  if(pair.some(v=>v!=='1')||process.env.GUEST_ERP_V168!=='1'||process.env.NEXT_PUBLIC_GUEST_ERP_V168!=='1'||
     process.env.GUEST_ACCOUNT_V165!=='1'||process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165!=='1')
    throw new ErpIssue('ERP_UNAVAILABLE',503);
  return true;
}
export function erpMode(){
  if(replicaMode())return true;
  const flags=[process.env.GUEST_ERP_V168,process.env.NEXT_PUBLIC_GUEST_ERP_V168];
  if(flags.every(v=>v===undefined||v==='0'))return false;
  if(flags.some(v=>v!=='1')||process.env.GUEST_ACCOUNT_V165!=='1'||process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165!=='1')
    throw new ErpIssue('ERP_UNAVAILABLE',503);
  return true;
}

type Item={sku:string;cantidad:number};
type Input={
  channel:Request168['channel'];customerId:number;cartId:string;items:Item[];
  link?:Request168['link'];previousCents?:number[];proof?:unknown;expires?:unknown;
};
type Line=Item&{title:string;description:string;model:string;brand:string;step:number;cents:number;subtotal:number};
type Quote={lines:Line[];totalCents:number;minimumCents:number;expires:number;proof:string;canConfirm:boolean};
type Prior={orderId:number;recovered:true};
type Op=Request168['action'];
const positive=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>0;
const ref=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid=():never=>{throw new ErpIssue('INVALID',400)};
const failed=(action:Op):never=>{throw new ErpIssue(action==='confirm'?'ERP_PENDING':'ERP_UNAVAILABLE',503)};

export function context(input:Input){
  const {customerId,channel,cartId,link}=input;
  if(!positive(customerId)||!ref(cartId)||!['web','whatsapp'].includes(channel)||
    !Array.isArray(input.items)||input.items.length===0||input.items.length>250)return invalid();
  if(channel==='whatsapp'?(!link||!ref(link.series)||!positive(link.version)||
      (link.prospectId!==undefined&&!positive(link.prospectId))):link!==undefined)return invalid();
  const seen=new Set<string>();
  const items=input.items.map(row=>{
    if(!object(row)||Object.keys(row).length!==2||typeof row.sku!=='string'||!/^[A-Z0-9]{7,30}$/.test(row.sku)||
       !positive(row.cantidad)||row.cantidad>9999||seen.has(row.sku))return invalid();
    seen.add(row.sku);
    return {sku:row.sku,cantidad:row.cantidad};
  });
  const origin=link?{series:link.series,version:link.version,prospectId:link.prospectId}:undefined;
  // No cambiar la clave de registro al cambiar precios, sesión o versión del enlace.
  const selection=digest([channel,customerId,cartId,origin,items]);
  return {base:{schema:'account/168' as const,channel,customerId,operation:cartId,selection,link:origin},items};
}
async function call(request:Request168){
  const {action}=request;
  let v:unknown;
  try{v=await exchange168(request)}catch{return failed(action)}
  if(!object(v)||v.schema!==request.schema||v.operation!==request.operation||v.customerId!==request.customerId||
    v.channel!==request.channel||v.selection!==request.selection||v.action!==action)return failed(action);
  if(v.state==='pending')throw new ErpIssue('ERP_PENDING',409);
  if(v.state==='recorded'){
    if(!positive(v.orderId))return failed(action);
    return v;
  }
  if(v.orderId!==undefined)return failed(action);
  if(v.state==='denied'&&typeof v.reason==='string'&&['USED','ACCOUNT','STOCK','CHANGED','CHECK'].includes(v.reason)){
    if(action==='status'&&v.reason!=='USED')return failed(action);
    throw new ErpIssue(v.reason,v.reason==='ACCOUNT'?403:409);
  }
  if((action==='status'&&v.state==='empty')||(action==='review'&&v.state==='quote'))return v;
  return failed(action);
}
function label(v:unknown,required=false){
  if(typeof v!=='string'||v.length>500||(required&&!v.trim()))return failed('review');
  return v;
}
export function prices(v:Record<string,unknown>,items:Item[],policy:Policy){
  const raw=v.lines;
  if(v.currency!=='USD'||v.allowed!==true||(v.purchase!=='first'&&v.purchase!=='repeat')||
    typeof v.revision!=='string'||!/^[A-Za-z0-9._:-]{1,160}$/.test(v.revision)||
    !positive(v.expires)||v.expires<=Date.now()||!Array.isArray(raw)||raw.length!==items.length)return failed('review');
  let totalCents=0;
  const lines=items.map((item,i)=>{
    const r:unknown=raw[i];
    if(!object(r)||r.sku!==item.sku||r.cantidad!==item.cantidad||!positive(r.step)||item.cantidad%r.step!==0||
       !positive(r.cents)||r.cents>2147483647||r.subtotal!==r.cents*item.cantidad)return failed('review');
    totalCents+=r.subtotal;
    return {...item,title:label(r.title,true),description:label(r.description),model:label(r.model),
      brand:label(r.brand),step:r.step,cents:r.cents,subtotal:r.subtotal};
  });
  if(!positive(totalCents)||v.totalCents!==totalCents)return failed('review');
  const minimumCents=v.purchase==='repeat'?policy.repeat:policy.first;
  return {lines,totalCents,minimumCents,revision:v.revision,purchase:v.purchase,expires:v.expires};
}

export function erpAccount(input:Input&{action:'status'},policy:Policy):Promise<{orderId:number|null}>;
export function erpAccount(input:Input&{action:'review'},policy:Policy):Promise<Quote|Prior>;
export function erpAccount(input:Input&{action:'confirm'},policy:Policy):Promise<{orderId:number;repeated:boolean}>;
export async function erpAccount(input:Input&{action:Op},policy:Policy){
  if(replicaMode()||!erpMode()||policy.first!==20000||policy.repeat!==0||policy.key.length<32)return failed('review');
  const {action,previousCents}=input;
  if(!['status','review','confirm'].includes(action))return invalid();
  const {base,items}=context(input);
  if(previousCents!==undefined&&(action!=='review'||!Array.isArray(previousCents)||previousCents.length!==items.length||
      !previousCents.every(n=>positive(n)&&n<=2147483647)))return invalid();
  // La recuperación tiene prioridad incluso si cambió el stock o venció la revisión.
  const status=await call({...base,action:'status'});
  const orderId=status.state==='recorded'?Number(status.orderId):null;
  if(action==='status')return {orderId};
  if(orderId)return action==='review'?{orderId,recovered:true}:{orderId,repeated:true};
  if(action==='confirm'){
    if(typeof input.proof!=='string'||!/^[a-f0-9]{64}$/.test(input.proof)||!positive(input.expires))return invalid();
    if(input.expires<=Date.now())throw new ErpIssue('EXPIRED',409);
  }
  const reply=await call({...base,items,action:'review'});
  if(reply.state==='recorded')return action==='review'?{orderId:Number(reply.orderId),recovered:true}:
    {orderId:Number(reply.orderId),repeated:true};
  const quote=prices(reply,items,policy);
  const {lines,totalCents,minimumCents,revision}=quote;
  const expires=action==='confirm'?Number(input.expires):Math.min(quote.expires,Date.now()+900000);
  const proof=createHmac('sha256',policy.key).update(JSON.stringify(['account/168',base,{...quote,expires}])).digest();
  const canConfirm=totalCents>=minimumCents&&process.env.GUEST_CART_CHECKOUT==='1';
  if(action==='review'){
    const changes:Difference[]=previousCents?lines.flatMap((l,i)=>previousCents[i]===l.cents?[]:
      [{sku:l.sku,kind:'price' as const,unitCents:l.cents}]):[];
    if(changes.length)throw new ErpIssue('DIFFERENCES',409,changes);
    return {lines,totalCents,minimumCents,expires,proof:proof.toString('hex'),canConfirm};
  }
  if(expires<=Date.now())throw new ErpIssue('EXPIRED',409);
  if(!timingSafeEqual(proof,Buffer.from(String(input.proof),'hex')))throw new ErpIssue('CHANGED',409);
  if(totalCents<minimumCents)throw new ErpIssue('MINIMUM',409);
  if(!canConfirm)throw new ErpIssue('OFF',404);
  // El ERP vuelve a comprobar la revisión y registra a lo sumo un preliminar
  // por operación en una única transacción. Nunca reintentar aquí una escritura.
  await policy.beforeConfirm?.();
  if(expires<=Date.now()||quote.expires<=Date.now())throw new ErpIssue('EXPIRED',409);
  const receipt=await call({...base,items,revision,action:'confirm'});
  if(receipt.state!=='recorded'||receipt.revision!==revision||typeof receipt.repeated!=='boolean')return failed('confirm');
  return {orderId:Number(receipt.orderId),repeated:receipt.repeated};
}
