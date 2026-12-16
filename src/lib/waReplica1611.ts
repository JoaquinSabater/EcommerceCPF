// 1.6.11 · Eventos privados de la réplica. No registrar ni devolver los mensajes del ERP.
import type {NextRequest} from 'next/server';
import {sessionRef} from './guestSession';
import {ErpIssue,replicaMode} from './erp168';
import {event1611} from './erpTransport168';

const offline=():never=>{throw new ErpIssue('ERP_UNAVAILABLE',503)};
function fingerprint(req:NextRequest){
  const value=sessionRef(req);
  if(!value)throw new ErpIssue('LOGIN',401);
  return value.toString('hex');
}

async function event(input:Parameters<typeof event1611>[0]){
  if(!replicaMode())return offline();
  let response:unknown;
  try{response=await event1611(input)}catch{return offline()}
  if(!response||typeof response!=='object'||Array.isArray(response))return offline();
  const r=response as Record<string,unknown>;
  if((Object.keys(r).length===1||(Object.keys(r).length===2&&r.canConfirm===false))&&typeof r.code==='string'){
    if(r.code==='ACCOUNT')throw new ErpIssue('ACCOUNT',403);
    if(r.code==='LOGIN'||r.code==='INVALID')throw new ErpIssue('LOGIN',401);
    if(r.code==='REVIEW'||r.code==='USED')throw new ErpIssue('REVIEW',409);
    if(r.code==='STALE')throw new ErpIssue('STALE',409);
  }
  return r;
}

// Sólo se llama desde el adaptador firmado para el chat de origen.
// Esta salida nunca se incorpora al enlace ni a la respuesta del comprador.
export async function issueAccountCode(ref:string){
  const r=await event({action:'emitirCodigo',ref});
  if(Object.keys(r).length!==1||typeof r.code!=='string'||!/^\d{8}$/.test(r.code))return offline();
  return {code:r.code};
}

export async function verifyAccountCode(req:NextRequest,ref:string,code:string,version:number){
  if(!/^\d{8}$/.test(code))throw new ErpIssue('LOGIN',401);
  const r=await event({action:'verify',session:fingerprint(req),ref,code});
  if(Object.keys(r).length!==2||r.verified!==true||!Number.isSafeInteger(r.version))return offline();
  if(r.version!==version)throw new ErpIssue('STALE',409);
}

export async function claimAccount(req:NextRequest,ref:string,version:number){
  const r=await event({action:'useAccount',session:fingerprint(req),ref,version});
  if(Object.keys(r).length!==2||r.linked!==true||!Number.isSafeInteger(r.version)||r.version!==version+1)return offline();
  return r.version as number;
}

export async function syncSelection(req:NextRequest,ref:string){
  const r=await event({action:'link',session:fingerprint(req),ref});
  if(Object.keys(r).length!==1||r.ok!==true)return offline();
}
