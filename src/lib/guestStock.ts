// 1.6.2 · Operaciones del servidor dentro de la transacción de la solicitud.
// La inspección no reserva unidades, no sustituye precios y no cambia el pedido.
import type {PoolConnection as CX,RowDataPacket} from 'mysql2/promise';
import {activeList,guestRows,isGuestSku,project,requireGuestLab,type GuestProduct} from './guestCatalog';
import {guestQuick} from './guestQuick';
import {check,ref64,valid} from './waDraft';
import {recordShortages,saveDecision} from './guestStockDemand';

type Item={sku:string;cantidad:number};
type Product=GuestProduct & {cents:number};
type Available=Product & {free:number};
export type StockIssue={
  sku:string;requested:number;offered:number;kind:'stock'|'step'|'unavailable';
  step:1|10;unitCents?:number;title?:string;
};
export type StockSuggestion={
  sku:string;title:string;unitCents:number;step:1|10;available:number;forSku?:string;
};
export type StockReview={
  issues:StockIssue[];suggestions:StockSuggestion[];totalCents:number;minimumCents:number;
};

function guard(items:readonly Item[],limit:number,key?:string){
  check(process.env.GUEST_STOCK_V162==='1'&&process.env.GUEST_SHOW_PRICES==='1'&&
    process.env.GUEST_CART_CHECKOUT==='1'&&process.env.GUEST_FIRST_MIN_CENTS==='20000','OFF',404);
  check(key===undefined||ref64(key));
  check(Array.isArray(items)&&items.length<=limit);
  const seen=new Set<string>();
  for(const item of items){
    check(item&&isGuestSku(item.sku)&&!seen.has(item.sku)&&valid(item.cantidad)&&item.cantidad<=9999);
    seen.add(item.sku);
  }
}

type List=Awaited<ReturnType<typeof activeList>>;
function priced(r:RowDataPacket,list:List):Product|null{
  const p=project(r,true),ref=list.prices.get(r.sku);
  if(!p||!ref||!isGuestSku(p.sku)||!valid(p.cents)||p.cents!==ref.cents||p.step!==ref.step||
    p.description.length>255||/[\p{Cc}\p{Cf}]/u.test(p.description))return null;
  return {...p,cents:p.cents};
}

async function snapshot(cx:CX,items:readonly Item[]){
  check(items.length);
  const list=await activeList(cx,true);
  const ids=items.map(it=>it.sku).sort();
  const [rows]=await cx.execute<RowDataPacket[]>(
    'SELECT p.*,calcular_stock_fisico(p.sku)-calcular_stock_comprometido(p.sku) libre FROM ('+
    guestRows+' AND a.codigo_interno IN ('+ids.map(()=>'?').join(',')+') ORDER BY a.codigo_interno FOR SHARE) p',['',...ids]);
  const index=new Map<string,Available>();
  const seen=new Set<string>();
  for(const r of rows){
    check(!seen.has(r.sku),'CHECK',409);
    seen.add(r.sku);
    const p=priced(r,list);
    if(!p)continue;
    // Dato ausente o ilegible no significa agotado.
    if(r.libre==null||!Number.isSafeInteger(Number(r.libre)))continue;
    index.set(p.sku,{...p,free:Math.max(0,Number(r.libre))});
  }
  check(Date.now()<list.until,'EXPIRED',409);
  return {list,index};
}

// Solo el stock de un múltiplo adicional. El cliente no recibe las existencias.
// Los reemplazos son del mismo equipo y tipo, el surtido se rotula por separado.
async function suggest(cx:CX,items:readonly Item[],known:Map<string,Available>,list:List,
  issues:StockIssue[],short:boolean){
  const selected=new Set(items.map(x=>x.sku));
  const blocked=new Set(issues.map(x=>x.sku));
  const family=issues.map(i=>known.get(i.sku)?.category).find(Boolean)??known.values().next().value?.category;
  if(!family)return [];
  const result:StockSuggestion[]=[];
  const add=(p:GuestProduct,forSku?:string)=>{
    if(result.length>=5||!valid(p.cents)||blocked.has(p.sku)||result.some(x=>x.sku===p.sku))return;
    result.push({sku:p.sku,title:p.description,unitCents:p.cents,step:p.step,available:p.step,...(forSku?{forSku}:{})});
  };
  const stock=new Map<string,boolean>();
  // Solo candidatos elegibles para sumar una presentación, aunque ya estén en el carrito.
  for(const {sku,cantidad} of items){
    const p=known.get(sku);
    stock.set(sku,!!p&&!blocked.has(sku)&&cantidad+p.step<=Math.min(p.free,9999));
  }
  if(process.env.GUEST_QUICK_V160==='1'){
    const [rows]=await cx.execute<RowDataPacket[]>(guestRows+' ORDER BY a.codigo_interno LIMIT 10001',['']);
    check(rows.length<=10000,'CHECK',409);
    const index=new Map<string,Product>();
    for(const r of rows){
      const p=priced(r,list);
      if(!p||selected.has(p.sku)&&!known.has(p.sku))continue;
      check(!index.has(p.sku),'CHECK',409);
      index.set(p.sku,p);
    }
    const verify=async(keys:string[])=>{
      const ids=keys.filter(k=>!stock.has(k)&&index.has(k));
      if(!ids.length)return;
      const [s]=await cx.execute<RowDataPacket[]>(
        'SELECT codigo_interno sku, calcular_stock_fisico(codigo_interno)-calcular_stock_comprometido(codigo_interno) libre '+
        'FROM articulos WHERE codigo_interno IN ('+ids.map(()=>'?').join(',')+')',ids);
      for(const r of s)stock.set(r.sku,Number.isSafeInteger(Number(r.libre))&&Number(r.libre)>=index.get(r.sku)!.step);
    };
    const affected=issues.filter(i=>i.kind==='stock').map(i=>i.sku);
    const q=await guestQuick(cx,{family,selected:affected,priced:false,candidates:[...index.values()],index,stock,check:verify});
    for(const group of q.alternatives){
      if(!affected.includes(group.sku))continue;
      for(const p of group.options)if(stock.get(p.sku))add(p,group.sku);
    }
    if(short)for(const p of [...q.top,...q.more])if(stock.get(p.sku))add(p);
  }
  if(short)for(const p of known.values())if(stock.get(p.sku))add(p);
  return result;
}

export async function inspectStock(cx:CX,items:readonly Item[],key:string):Promise<StockReview>{
  guard(items,250,key);
  check(ref64(key));
  const {list,index}=await snapshot(cx,items);
  const issues:StockIssue[]=[];
  let totalCents=0;
  for(const {sku,cantidad:requested} of items){
    const p=index.get(sku);
    if(!p){
      issues.push({sku,requested,offered:0,kind:'unavailable',step:1});
      continue;
    }
    const offered=Math.floor(Math.min(p.free,requested)/p.step)*p.step;
    totalCents+=p.cents*offered;
    check(Number.isSafeInteger(totalCents),'CHECK',409);
    if(offered<requested)issues.push({sku,requested,offered,kind:requested%p.step?'step':'stock',
      step:p.step,unitCents:p.cents,title:p.description});
  }
  const minimumCents=20000,short=totalCents<minimumCents;
  const suggestions=short||issues.some(i=>i.kind==='stock')
    ?await suggest(cx,items,index,list,issues,short):[];
  check(Date.now()<list.until,'EXPIRED',409);
  const shortages=issues.filter(i=>i.kind==='stock');
  if(shortages.length)await recordShortages(cx,key,shortages);
  return {issues,suggestions,totalCents,minimumCents};
}

async function quote(cx:CX,items:readonly Item[]){
  const {index}=await snapshot(cx,items);
  return items.map(({sku,cantidad})=>{
    const p=index.get(sku);
    check(p&&cantidad<=p.free&&cantidad%p.step===0,'CHANGED',409);
    return {sku,cantidad,unitCents:p.cents,title:p.description};
  });
}

// El servicio de WhatsApp coteja primero permiso, revisión y códigos habilitados.
export async function checkStockChoice(cx:CX,items:readonly Item[]){
  guard(items,20);
  return quote(cx,items);
}

// Llamar con la selección completa al aceptar y en la transacción del acuse.
// Una baja explícita de todos los artículos es válida antes del acuse.
export async function acceptStock(cx:CX,key:string,items:readonly Item[],orderId?:number){
  guard(items,250,key);
  check(ref64(key)&&(orderId===undefined||valid(orderId)&&items.length>0));
  if(!items.length)await requireGuestLab(cx);
  const lines=items.length?await quote(cx,items):[];
  await saveDecision(cx,key,lines,orderId);
}
