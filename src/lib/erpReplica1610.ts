// 1.6.11 · Salida única al servicio de cuentas en una réplica aislada.
import {createHash,randomBytes} from 'node:crypto';
import type {NextRequest} from 'next/server';
import type {ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {db} from '@/data/mysql';
import {requireGuestLab} from './guestCatalog';
import {sessionRef} from './guestSession';
import {context,prices,ErpIssue,replicaMode} from './erp168';
import {exchange1610,type Exchange1610} from './erpTransport168';
import type {GuestDifference} from './guestDifferences';
import type {Policy as Minimum} from './guestOrder';

type Selection={customerId:number;cartId:string;items:{sku:string;cantidad:number}[];channel:'web'|'whatsapp';
  link?:{ref:string;series:string;version:number;prospectId?:number}};
type Input=Selection&{action:'review'|'recover'|'confirm';accepted?:unknown;proof?:unknown;expires?:unknown;previousCents?:number[]};
type Policy=Minimum&{req:NextRequest;beforeConfirm:()=>Promise<void>};
type State='reviewing'|'quote'|'pending'|'recorded'|'rejected';
const positive=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>0;
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const digest=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest();
const invalid=():never=>{throw new ErpIssue('INVALID',400)};
const pending=():never=>{throw new ErpIssue('ERP_PENDING',409)};
const offline=():never=>{throw new ErpIssue('ERP_UNAVAILABLE',503)};
const check=(n:number)=>{if(n!==1)return pending()};

async function session(req:NextRequest,customerId:number){
  if(!replicaMode()||!positive(customerId))return offline();
  const hash=sessionRef(req);
  if(!hash)throw new ErpIssue('LOGIN',401);
  await requireGuestLab(db);
  return {session:hash.toString('hex'),customerId};
}
const only=(o:Record<string,unknown>,...keys:string[])=>
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));

// Una respuesta sin identidad sólo sirve para informar un error. Nunca autoriza
// una compra, acredita un comprobante ni permite levantar un envío pendiente.
async function envelope(input:Exchange1610){
  let res:unknown;
  try{res=await exchange1610(input)}catch{return offline()}
  if(!obj(res))return offline();
  if(only(res,'result')||!('result' in res)){
    const error=only(res,'result')?res.result:res;
    if(obj(error)&&(only(error,'code')||(only(error,'code','canConfirm')&&error.canConfirm===false))){
      if(error.code==='LOGIN')throw new ErpIssue('LOGIN',401);
      if(error.code==='ACCOUNT')throw new ErpIssue('ACCOUNT',403);
      if(error.code==='INVALID')return invalid();
      if(error.code==='USED'||error.code==='REVIEW'||error.code==='CHECK')return pending();
    }
    return offline();
  }
  const historical=input.route==='estado'&&only(res,'customerId','result');
  if(res.customerId!==input.customerId||!obj(res.result)||(!historical&&
      (!only(res,'customerId','purchase','result')||(res.purchase!=='first'&&res.purchase!=='repeat'))))return offline();
  return {result:res.result,purchase:res.purchase};
}
async function request(input:Exchange1610){
  const {result,purchase}=await envelope(input);
  if(purchase!=='first'&&purchase!=='repeat')return offline();
  return {result,purchase};
}
export async function replicaSession(req:NextRequest,customerId:number){
  const auth=await session(req,customerId);
  const {result}=await request({...auth,route:'cuenta',body:{action:'status'}});
  return result.signedIn===true&&Object.keys(result).length===1;
}
async function operation(input:Selection,policy:Policy){
  const {base,items}=context(input);
  if(input.link&&!hex(input.link.ref))return invalid();
  if(policy.first!==20000||policy.repeat!==0||policy.key.length<32)return offline();
  const auth=await session(policy.req,input.customerId);
  const id=digest([base.channel,base.operation]);
  const selection=digest([base.selection,input.link?.ref]);
  return {auth,id,selection,items};
}
type Operation=Awaited<ReturnType<typeof operation>>;
async function identify(op:Operation){
  const {result,purchase}=await request({...op.auth,route:'cuenta',body:{action:'status'}});
  if(result.signedIn!==true||!only(result,'signedIn'))throw new ErpIssue('LOGIN',401);
  return {...op,purchase};
}
type Verified=Awaited<ReturnType<typeof identify>>;
async function current({id,selection}:Operation){
  const [rows]=await db.execute<RowDataPacket[]>('SELECT seleccion,estado,revision,sello,acuse FROM carrito_envio_1610 WHERE operacion=?',[id]);
  const r=rows[0];
  if(!r)return null;
  if(!selection.equals(r.seleccion))throw new ErpIssue('USED',409);
  if(!['reviewing','quote','pending','recorded','rejected'].includes(r.estado))return offline();
  if(r.estado==='recorded'&&!positive(r.acuse))return offline();
  return {state:r.estado as State,orderId:r.acuse as number|null,revision:r.revision as Buffer,seal:r.sello as Buffer|null};
}
// El estado no depende de que hoy exista una clasificación de compra.
// El ERP valida la sesión, el titular, la referencia, la versión y los renglones.
async function statusOf(input:Selection,op:Operation){
  const {channel,cartId,link}=input;
  const body={channel,cartId,items:op.items,...(link?{ref:link.ref,version:link.version}:{})};
  const {result:r}=await envelope({...op.auth,route:'estado',body});
  if(r.state==='recorded'&&only(r,'state','orderId')&&positive(r.orderId))return r.orderId;
  if(r.state==='pending'&&only(r,'state'))return 'pending';
  if(r.state==='empty'&&only(r,'state'))return 'empty';
  if(!only(r,'code','canConfirm')||r.canConfirm!==false)return offline();
  if(r.code==='LOGIN')throw new ErpIssue('LOGIN',401);
  if(r.code==='ACCOUNT')throw new ErpIssue('ACCOUNT',403);
  if(r.code==='INVALID')return invalid();
  if(r.code==='USED'||r.code==='REVIEW'||r.code==='CHECK')return 'pending';
  if(r.code==='STALE'||r.code==='EXPIRED'||r.code==='CHANGED')throw new ErpIssue(r.code,409);
  return offline();
}

// Releer la fila después del intercambio. Otra pestaña puede haber obtenido
// el turno de envío mientras se consultaba al ERP. Nunca borrar un pendiente.
async function reconcile(input:Selection,op:Operation,releaseQuote=false){
  const status=await statusOf(input,op);
  const row=await current(op);
  if(typeof status==='number'){
    if(!row){
      await db.execute("INSERT INTO carrito_envio_1610(operacion,seleccion,estado,revision,acuse) "+
        "VALUES(?,?,'recorded',?,?) ON DUPLICATE KEY UPDATE operacion=operacion",
        [op.id,op.selection,randomBytes(16),status]);
    }else if(row.state!=='recorded'){
      await db.execute("UPDATE carrito_envio_1610 SET estado='recorded',sello=NULL,acuse=? "+
        "WHERE operacion=? AND seleccion=? AND revision=? AND estado=?",
        [status,op.id,op.selection,row.revision,row.state]);
    }
    if((await current(op))?.orderId!==status)return pending();
    return {orderId:status,recoveryRequired:false};
  }
  if(status==='pending'||row?.state==='pending'||row?.state==='recorded'||
     (releaseQuote&&row?.state==='reviewing'))return {recoveryRequired:true};
  if(releaseQuote&&row?.state==='quote'){
    const [cleared]=await db.execute<ResultSetHeader>("UPDATE carrito_envio_1610 SET estado='rejected',sello=NULL "+
      "WHERE operacion=? AND seleccion=? AND revision=? AND estado='quote'",[op.id,op.selection,row.revision]);
    check(cleared.affectedRows);
  }
  return {recoveryRequired:false};
}
export async function replicaStatus(input:Selection,policy:Policy){
  return reconcile(input,await operation(input,policy));
}

function readChanges(raw:unknown,items:Selection['items']):GuestDifference[]{
  if(!Array.isArray(raw)||!raw.length||raw.length>items.length)return offline();
  const seen=new Set<string>();
  return raw.map((r:unknown)=>{
    if(!obj(r)||typeof r.sku!=='string'||seen.has(r.sku))return offline();
    const {sku,kind}=r;
    const item=items.find(i=>i.sku===sku);
    if(!item)return offline();
    seen.add(sku);
    if(kind==='price'&&positive(r.unitCents)&&r.unitCents<=2147483647)return {sku,kind,unitCents:r.unitCents};
    if(kind==='stock'&&Number.isInteger(r.offered)&&Number(r.offered)>=0&&Number(r.offered)<item.cantidad)
      return {sku,kind,offered:Number(r.offered)};
    if(kind==='step'&&positive(r.step)&&r.step<=9999)return {sku,kind,step:r.step};
    if(kind==='unavailable')return {sku,kind};
    return offline();
  });
}
// La tabla sólo impide duplicar el envío. La existencia del pedido la prueba el acuse del ERP.
// Un cambio de estado se gana por comparación atómica, sin mantener transacciones durante el intercambio.
async function beginReview(v:Verified,revision:Buffer){
  await db.execute("INSERT INTO carrito_envio_1610(operacion,seleccion,estado,revision) VALUES(?,?,'reviewing',?) "+
    "ON DUPLICATE KEY UPDATE operacion=operacion",[v.id,v.selection,revision]);
  const row=await current(v);
  if(!row)return offline();
  if(row.revision.equals(revision))return;
  if(row.state==='pending')return pending();
  if(row.state==='recorded')return row.orderId!;
  const [claimed]=await db.execute<ResultSetHeader>("UPDATE carrito_envio_1610 SET estado='reviewing',revision=?,sello=NULL "+
    "WHERE operacion=? AND seleccion=? AND revision=? AND (estado IN ('quote','rejected') OR "+
    "(estado='reviewing' AND actualizado<CURRENT_TIMESTAMP(3)-INTERVAL 30 SECOND))",[revision,v.id,v.selection,row.revision]);
  if(claimed.affectedRows!==1)throw new ErpIssue('CHECK',409);
}
function proofKey(v:Verified,proof:unknown,expires:unknown){
  return digest([v.auth.session,v.purchase,proof,expires]);
}
async function finish(v:Verified,rev:Buffer,from:'pending'|'reviewing',state:'quote'|'recorded'|'rejected'|'pending',
    seal:Buffer|null=null,orderId:number|null=null){
  const [r]=await db.execute<ResultSetHeader>('UPDATE carrito_envio_1610 SET estado=?,sello=?,acuse=? '+
    'WHERE operacion=? AND seleccion=? AND revision=? AND estado=?',[state,seal,orderId,v.id,v.selection,rev,from]);
  if(!r.affectedRows&&orderId&&(await current(v))?.orderId===orderId)return;
  check(r.affectedRows);
}

export async function replicaAccount(input:Input,policy:Policy){
  const {action,proof,expires,previousCents,cartId,link}=input;
  const confirm=action==='confirm',recover=action==='recover';
  if(!confirm&&!recover&&action!=='review')return invalid();
  if(confirm&&(!hex(proof)||!positive(expires)||input.accepted!==true))return invalid();
  if(previousCents!==undefined&&(confirm||!Array.isArray(previousCents)||previousCents.length!==input.items?.length||
     !previousCents.every(n=>positive(n)&&n<=2147483647)))return invalid();
  const op=await operation(input,policy);
  const status=await reconcile(input,op,recover);
  if(status.orderId)return confirm?{orderId:status.orderId,repeated:true}:{orderId:status.orderId,recovered:true};
  if(status.recoveryRequired)return pending();
  if(recover)return {state:'empty' as const,canConfirm:false};
  const v=await identify(op);
  const {auth,purchase,items}=v;
  const row=await current(v);
  if(row?.state==='pending'||row?.state==='recorded')return pending();
  const rev=randomBytes(16);
  if(confirm){
    if(process.env.GUEST_CART_CHECKOUT!=='1')throw new ErpIssue('OFF',404);
    if(!row||row.state!=='quote'||!row.seal?.equals(proofKey(v,proof,expires)))throw new ErpIssue('CHANGED',409);
    await policy.beforeConfirm();
    if(Number(expires)<=Date.now())throw new ErpIssue('EXPIRED',409);
    const [lock]=await db.execute<ResultSetHeader>("UPDATE carrito_envio_1610 SET estado='pending',revision=?,sello=NULL "+
      "WHERE operacion=? AND seleccion=? AND revision=? AND estado='quote' AND sello=?",[rev,v.id,v.selection,row.revision,row.seal]);
    check(lock.affectedRows);
  }else{
    const prior=await beginReview(v,rev);
    if(prior)return {orderId:prior,recovered:true};
  }
  const acceptance=confirm?{accepted:true,proof,expires}:{};
  const route=link?'seleccion':confirm?'confirmar':'revisar';
  const body=link?{ref:link.ref,version:link.version,action:confirm?'confirm':'review',...acceptance}:
    {cartId,items,...(previousCents?{previousCents}:{}),...acceptance};
  const from=confirm?'pending':'reviewing';
  let settled=false;
  try{
    const response=await request({...auth,route,body});
    const r=response.result;
    if('orderId' in r){
      if(!positive(r.orderId)||Object.keys(r).length!==2||(confirm?typeof r.repeated!=='boolean':r.recovered!==true))return offline();
      await finish(v,rev,from,'recorded',null,r.orderId);
      return confirm?{orderId:r.orderId,repeated:r.repeated===true}:{orderId:r.orderId,recovered:true};
    }
    if(response.purchase!==purchase)return pending();
    if('code' in r){
      if(['REVIEW','USED'].includes(String(r.code))||(confirm&&r.code==='CHECK'))return pending();
      if(!only(r,'code','canConfirm',...(r.code==='DIFFERENCES'?['differences']:[])))return offline();
      if(r.canConfirm!==false||typeof r.code!=='string'||
        !['EXPIRED','CHANGED','STALE','DIFFERENCES','ACCOUNT','LOGIN','INVALID','OFF','STOCK','CHECK'].includes(r.code))return offline();
      const changes=r.code==='DIFFERENCES'?readChanges(r.differences,items):undefined;
      await finish(v,rev,from,'rejected');
      settled=true;
      throw new ErpIssue(r.code,r.code==='LOGIN'?401:r.code==='ACCOUNT'?403:r.code==='INVALID'?400:409,changes);
    }
    if(confirm||!only(r,'lines','totalCents','canConfirm','proof','expires')||!hex(r.proof)||r.canConfirm!==true||!positive(r.expires)||r.expires>Date.now()+900000)return offline();
    const {lines,totalCents,minimumCents}=prices({lines:r.lines,totalCents:r.totalCents,expires:r.expires,
      allowed:true,currency:'USD',revision:r.proof,purchase},items,policy);
    const changes=previousCents?lines.flatMap((l,i)=>l.cents===previousCents[i]?[]:
      [{sku:l.sku,kind:'price' as const,unitCents:l.cents}]):[];
    if(changes.length)throw new ErpIssue('DIFFERENCES',409,changes);
    const canConfirm=totalCents>=minimumCents&&process.env.GUEST_CART_CHECKOUT==='1';
    await finish(v,rev,from,canConfirm?'quote':'rejected',canConfirm?proofKey(v,r.proof,r.expires):null);
    return {lines,totalCents,minimumCents,expires:r.expires,proof:r.proof,canConfirm};
  }catch(e){
    if(settled)throw e;
    if(confirm)return pending();
    await finish(v,rev,'reviewing',e instanceof ErpIssue&&e.code==='ERP_PENDING'?'pending':'rejected');
    throw e;
  }
}
