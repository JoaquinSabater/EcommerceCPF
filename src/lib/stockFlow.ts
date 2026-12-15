import type {PoolConnection,RowDataPacket} from 'mysql2/promise';
import {check,mac,parseItems,persist,ref64,same,type Payload} from './waDraft';
import {requirePending,pendingItems,type Visitor} from './guestPending';
import {acceptStock,inspectStock,checkStockChoice} from './guestStock';

export const flowEnabled=()=>process.env.GUEST_STOCK_V162==='1'&&process.env.NEXT_PUBLIC_GUEST_STOCK_V162==='1';
export function demandKey(key:string,v:Visitor){
  return mac(key,'stock/v162',v.subject,v.draft?.serie??v.attempt);
}

// El visitante elige cantidades y una opción. El servidor reconstruye el resto.
export async function stockFlow(cx:PoolConnection,key:string,v:Visitor,b:Payload){
  requirePending();
  check(flowEnabled(),'OFF',404);
  const d=v.draft;
  const items=pendingItems(v.items);
  check(!d||(!d.state.pendingId&&d.state.arm&&d.state.accountId===null&&items.length<=20),'CHECK',409);
  const apply=b.action==='stockApply';
  if(apply&&!d)await cx.execute('INSERT INTO arm_intentos(intento) VALUES(?) ON DUPLICATE KEY UPDATE intento=intento',[v.attempt]);
  const [prior]=await cx.execute<RowDataPacket[]>('SELECT 1 FROM arm_solicitudes WHERE intento=? LIMIT 1',[v.attempt]);
  check(!prior.length,'USED',409);
  const id=demandKey(key,v);
  const plan=await inspectStock(cx,items,id);
  const expires=apply?b.expires:Date.now()+300000;
  check(typeof expires==='number'&&Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+300000,'EXPIRED',409);
  const proof=mac(key,'stock/plan/v162',id,v.attempt,items,d?.state.version,plan,expires);
  if(!apply)return {...plan,proof,expires,limit:d?20:250,lines:items.length};
  check(ref64(b.proof)&&same(b.proof,proof),'CHANGED',409);
  const {quantities,extra}=b;
  check(Array.isArray(quantities)&&quantities.length===plan.issues.length&&typeof extra==='string');
  check(plan.issues.length>0||extra.length>0);
  const changes=new Map<string,number>();
  plan.issues.forEach((issue,i)=>{
    const n=quantities[i];
    check(Number.isSafeInteger(n)&&n>=0&&n<=issue.offered&&n%issue.step===0);
    changes.set(issue.sku,n);
  });
  const next=items.map(({sku,cantidad})=>({sku,cantidad:changes.get(sku)??cantidad})).filter(x=>x.cantidad>0);
  if(extra){
    const add=plan.suggestions.find(x=>x.sku===extra);
    check(add&&add.available>=add.step&&!changes.has(add.sku));
    const previous=next.find(x=>x.sku===extra);
    if(previous)previous.cantidad+=add.step;
    else next.push({sku:extra,cantidad:add.step});
  }
  check(next.length>0&&next.length<=(d?20:250)&&next.every(l=>l.cantidad<=9999));
  if(d){
    const priced=await checkStockChoice(cx,next);
    d.state.items=parseItems(priced,20);
    d.state.version++;
    d.state.edited=true;
    await persist(cx,d);
  }
  await acceptStock(cx,id,next);
  return {items:d?d.state.items:next,version:d?.state.version};
}
