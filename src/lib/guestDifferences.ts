// Carrito 1.5.4 · Diagnóstico previo. Los precios salen de la lista y el ERP actuales.
// Nunca crea un pedido, acepta sustituciones ni autoriza el cierre por su cuenta.
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {activeList,guestIdentity,isGuestSku} from './guestCatalog';
import {createCartReader} from './cartStore';
import {armSeller,checkAccountSeller} from './armMode';

type DB=Pick<Pool,'execute'>;
type Line={sku:string;cantidad:number;unitCents:number};
export type GuestDifference={sku:string;kind:'price'|'stock'|'step'|'unavailable';unitCents?:number;step?:number;offered?:number};
const positive=(n:unknown)=>Number.isSafeInteger(n) && Number(n)>0;
function fail(code:'INVALID'|'ACCOUNT'|'CHECK'|'CHANGED'):never{
  throw Object.assign(new Error(code),{code});
}

// La alternativa de primera compra es exclusiva del servidor. No se aceptan
// permisos enviados por el navegador ni se reutilizan datos entre solicitudes.
type FirstCheck=(db:DB,id:number)=>Promise<{vence:number;vendedor_id:number|null;recompra_verificada:0}>;
async function inspect(db:DB,id:number,skus:string[],first?:FirstCheck){
  if(!Array.isArray(skus)||!skus.length||skus.length>250||new Set(skus).size!==skus.length||
     !skus.every(isGuestSku))fail('INVALID');
  if(!positive(id)||id===2223)fail('ACCOUNT');
  // activeList exige base aislada, lista íntegra y vigente antes de leer clientes.
  const list=await activeList(db).catch(()=>fail('CHECK'));
  const reader=createCartReader(db);
  const account=await reader.loadAccount(id);
  if(!account)fail('ACCOUNT');
  let validUntil:number;
  if(first){
    const seller=armSeller();
    const verified=await first(db,id);
    if(verified.recompra_verificada!==0||verified.vendedor_id!==seller)fail('ACCOUNT');
    validUntil=verified.vence;
  }else{
    const [permissions]=await db.execute<RowDataPacket[]>(
      'SELECT alta_verificada, condiciones_verificadas, recompra_verificada, vence, revision, auth_id, vendedor_id, tecnico, referencia '+
      'FROM carrito_invitado_habilitacion WHERE cliente_id=? LIMIT 2',[id]);
    const flags=permissions[0];
    if(permissions.length!==1||flags.alta_verificada!==1||flags.condiciones_verificadas!==1||
      ![0,1].includes(flags.recompra_verificada)||!positive(Number(flags.revision))||
      !positive(Number(flags.auth_id))||!positive(Number(flags.vendedor_id))||
      typeof flags.referencia!=='string'||flags.referencia.length<8)fail('ACCOUNT');
    await checkAccountSeller(db,flags);
    validUntil=Number(flags.vence);
  }
  if(!positive(validUntil)||Date.now()>=validUntil)fail('ACCOUNT');
  const status=new Map<string,{title:string;step:number;unitCents:number;available:number}>();
  for(let i=0;i<skus.length;i+=20){
    const rows=await reader.publicStatus(account,skus.slice(i,i+20));
    for(const row of rows){
      if(!row||!positive(row.marca_id))continue;
      const label=guestIdentity(row.item_nombre,row.marca_nombre,row.modelo,row.subcategoria_nombre);
      const ref=list.prices.get(row.codigo_interno);
      if(!label||!ref||ref.step!==(row.de_a_10?10:1)||ref.cents!==Math.round(row.precio_venta*100))continue;
      status.set(row.codigo_interno,{title:label.description,step:ref.step,unitCents:ref.cents,available:row.stock_real});
    }
  }
  if(Date.now()>=Math.min(list.until,validUntil))fail('CHECK');
  return status;
}

export async function guestDifferences(db:DB,id:number,items:Line[],first?:FirstCheck):Promise<GuestDifference[]>{
  if(!Array.isArray(items)||items.some(l=>!l||!positive(l.cantidad)||l.cantidad>9999||
      !positive(l.unitCents)||l.unitCents>2147483647))fail('INVALID');
  const status=await inspect(db,id,items.map(l=>l.sku),first);
  const changes:GuestDifference[]=[];
  for(const {sku,cantidad,unitCents} of items){
    const item=status.get(sku);
    if(!item){changes.push({sku,kind:'unavailable'});continue;}
    if(item.available<cantidad||item.available<item.step){
      const show=process.env.GUEST_STOCK_V162==='1'&&process.env.NEXT_PUBLIC_GUEST_STOCK_V162==='1'&&
        process.env.GUEST_SHOW_PRICES==='1'&&Number.isSafeInteger(item.available);
      const offered=Math.max(0,Math.floor(Math.min(item.available,cantidad)/item.step)*item.step);
      changes.push({sku,kind:'stock',...(show?{offered}:{})});
    }
    if(cantidad%item.step!==0)changes.push({sku,kind:'step',step:item.step});
    if(item.unitCents!==unitCents)changes.push({sku,kind:'price',unitCents:item.unitCents});
  }
  return changes;
}

// Alta explícita de líneas por código. Lote indivisible, sin recorte ni sustitución.
export async function guestAdditional(db:DB,id:number,skus:string[],first?:FirstCheck):Promise<(Line & {title:string})[]>{
  const status=await inspect(db,id,skus,first);
  return skus.map(sku=>{
    const item=status.get(sku);
    // El borrador requiere títulos íntegros. No truncar una marca o un modelo.
    if(!item||item.available<item.step||item.title.length>255||/[\p{Cc}\p{Cf}]/u.test(item.title))fail('CHANGED');
    return {sku,cantidad:item.step,unitCents:item.unitCents,title:item.title};
  });
}
