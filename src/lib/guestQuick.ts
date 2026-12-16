// Pedido rápido 1.6.0. Solo servidor. Se proyectan productos públicos, nunca
// cantidades vendidas, facturación, identificadores internos ni datos de cuentas.
import type {Pool,RowDataPacket} from 'mysql2/promise';
import type {GuestProduct} from './guestCatalog';
import {classify,type SearchItem} from './catalogSearch';
export {guestDesignKey} from './guestDesigns';

type DB=Pick<Pool,'execute'>;
type Context={
  family:string; selected:string[]; exact?:string; priced:boolean;
  candidates:readonly SearchItem[]; index:ReadonlyMap<string,GuestProduct>;
  stock:ReadonlyMap<string,boolean>; check:(ids:string[])=>Promise<void>;
};
type Benefit={label:string;targetCents:number;until:number};
export type GuestQuick={
  family:string; from:string; through:string; top:GuestProduct[]; more:GuestProduct[];
  caution:boolean; partial:boolean; alternatives:{sku:string;options:GuestProduct[]}[];
  benefits:Benefit[]; minimumCents?:number;
};

const dateART=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires',
  year:'numeric',month:'2-digit',day:'2-digit'});
export function quickWindow(now:number){
  const day=(n:number)=>dateART.format(now-n*86_400_000);
  return {from:day(14),through:day(1)};
}

export type Sale={sku:string; units:number; amount:number; full:boolean};
const bit=(value:unknown)=>value===1||value==='1'||value===0||value==='0';
function positive(value:unknown){
  return (typeof value==='number'||typeof value==='string'&&/^[1-9]\d*$/.test(value))&&
    Number.isSafeInteger(Number(value))&&Number(value)>0;
}

// Fuentes opcionales e independientes. La ausencia de cualquiera de las dos
// vistas deja la función correspondiente sin datos y conserva el catálogo.
// 1.6.5 · El cero histórico de dispersión significa «sin medir». El indicador
// se evalúa sólo en el ERP. Para versiones anteriores se mantiene caution en falso.
async function sales(db:DB,group:string[],from:string,through:string):Promise<Sale[]>{
  if(!group.length)return [];
  const [rows]=await db.execute<RowDataPacket[]>(
    `SELECT r.sku, r.unidades, r.centavos, r.continuidad, r.cobertura, r.verificado
       FROM carrito_invitado_ranking_arm r
       JOIN JSON_TABLE(?, '$[*]' COLUMNS(sku VARCHAR(30) PATH '$')) g ON g.sku=r.sku
      WHERE r.desde=? AND r.hasta=? LIMIT 10001`,[JSON.stringify(group),from,through]);
  const valid=new Set(group),seen=new Set<string>(),rank:Sale[]=[];
  for(const r of rows){
    // Una publicación ambigua no permite afirmar un orden de ventas.
    if(!valid.has(r.sku)||seen.has(r.sku))return [];
    seen.add(r.sku);
    if(![r.continuidad,r.cobertura,r.verificado].every(bit)||
       !Number(r.verificado)||!Number(r.continuidad)||!positive(r.unidades)||!positive(r.centavos))continue;
    rank.push({sku:r.sku,units:Number(r.unidades),amount:Number(r.centavos),
      full:!!Number(r.cobertura)});
  }
  return rank;
}

async function benefits(db:DB,now:number):Promise<Benefit[]>{
  const [rows]=await db.execute<RowDataPacket[]>(
    `SELECT etiqueta, metaCentavos, desde, hasta, aprobado FROM carrito_invitado_beneficios_arm
     WHERE aprobado=1 AND desde<=? AND hasta>? ORDER BY metaCentavos, etiqueta LIMIT 17`,[now,now]);
  if(rows.length>16)return [];
  const out:Benefit[]=[],seen=new Set<string>();
  for(const r of rows){
    const label=typeof r.etiqueta==='string'?r.etiqueta.trim():'';
    if(!bit(r.aprobado)||!Number(r.aprobado)||!positive(r.metaCentavos)||Number(r.metaCentavos)>2147483647||
       !Number.isSafeInteger(Number(r.desde))||!positive(r.hasta)||r.desde==null||Number(r.desde)>now||Number(r.hasta)<=Date.now()||
       !label||label.length>80||/[<>@\u0000-\u001f\u007f]|https?:|www\./i.test(label))continue;
    if(seen.has(label))return [];
    seen.add(label);
    out.push({label,targetCents:Number(r.metaCentavos),until:Number(r.hasta)});
  }
  return out;
}

const phone=(p:GuestProduct)=>JSON.stringify([p.brand,p.model].map(k=>k.toLowerCase().replace(/\s+/g,'')));
const order=(a:Sale,b:Sale)=>a.sku.localeCompare(b.sku);
const units=(a:Sale,b:Sale)=>b.units-a.units||b.amount-a.amount||order(a,b);
const amount=(a:Sale,b:Sale)=>b.amount-a.amount||b.units-a.units||order(a,b);

// El catálogo y las sugerencias comparten fuente, controles y desempates.
export {sales as readQuickSales,units as compareUnits,amount as compareAmount};

// Seleccionar por orden, agrupando las consultas de disponibilidad. Un mismo
// SKU nunca se consulta dos veces en esta página, tampoco si ya estaba visible.
async function take(ctx:Context,keys:string[],count:number,used:Set<string>){
  const selected:GuestProduct[]=[];
  for(let i=0,size=50;i<keys.length&&selected.length<count;){
    const batch=keys.slice(i,i+size).filter(k=>!used.has(phone(ctx.index.get(k)!)));
    i+=size;
    size=Math.min(400,size*2);
    await ctx.check(batch);
    for(const sku of batch){
      const p=ctx.index.get(sku)!;
      if(ctx.stock.get(sku)&&!used.has(phone(p))){
        used.add(phone(p));
        selected.push({...p});
        if(selected.length===count)break;
      }
    }
  }
  return selected;
}

async function alternatives(ctx:Context){
  const requested=new Set([...(ctx.exact?[ctx.exact]:[]),...ctx.selected]);
  const missing=[...requested].filter(s=>ctx.stock.get(s)===false&&ctx.index.has(s)).slice(0,5);
  if(!missing.length)return [];
  // Solo equipos y tipos identificados. No deducir equivalencias de un
  // nombre parecido, un sufijo de teléfono ni una coincidencia parcial.
  const bySku=new Map(ctx.candidates.map(p=>[p.sku,p]));
  const used=new Set(requested);
  const result:GuestQuick['alternatives']=[];
  for(const sku of missing){
    const source=bySku.get(sku)!;
    const kind=classify(source);
    if(!['funda','camara','pantalla','tablet'].includes(kind)||
       /^(?:gen[eé]rico|universal|varios|n\/a|s\/m)$/i.test(source.model))continue;
    const ids=ctx.candidates.filter(p=>!used.has(p.sku)&&p.category===source.category&&
      p.brand===source.brand&&p.model===source.model&&classify(p)===kind).map(p=>p.sku);
    const options:GuestProduct[]=[];
    for(let i=0;i<ids.length&&options.length<3;i+=50){
      const batch=ids.slice(i,i+50);
      await ctx.check(batch);
      for(const key of batch)if(ctx.stock.get(key)){
        options.push({...ctx.index.get(key)!});
        used.add(key);
        if(options.length===3)break;
      }
    }
    if(options.length)result.push({sku,options});
  }
  return result;
}

async function assortment(ctx:Context,group:string[],ranking:Sale[]){
  const used=new Set<string>();
  const byUnits=ranking.sort(units).map(r=>r.sku);
  const top=await take(ctx,byUnits,3,used);
  top.push(...await take(ctx,ranking.sort(amount).map(r=>r.sku),2,used));
  const chosen=new Set(top.map(p=>p.sku));
  const notices=ranking.filter(r=>chosen.has(r.sku));
  for(const key of ctx.selected){
    const p=ctx.index.get(key);
    if(p?.category===ctx.family)used.add(phone(p));
  }
  // El surtido puede completarse con otros modelos disponibles sin atribuirles
  // ventas. Las alternativas no sustituyen ningún renglón de la selección.
  const more=await take(ctx,[...new Set([...byUnits,...group])],5,used);
  return {top,more,notices};
}

export async function guestQuick(db:DB,ctx:Context):Promise<GuestQuick>{
  const period=quickWindow(Date.now());
  const group=ctx.family?[...ctx.index.values()].filter(p=>p.category===ctx.family).map(p=>p.sku):[];
  const family=group.length?ctx.family:'';
  const ranking=await sales(db,group,period.from,period.through).catch(()=>[]);
  // Una consulta de stock adicional fallida invalida sólo sus sugerencias.
  // La búsqueda ya comprobó por separado los resultados y el carrito.
  const {top,more,notices}=await assortment(ctx,group,ranking).catch(()=>({top:[],more:[],notices:[]}));
  const options=await alternatives(ctx).catch(()=>[]);
  const active=ctx.priced?await benefits(db,Date.now()).catch(()=>[]):[];
  const valid=period.through===quickWindow(Date.now()).through;
  return {family,...period,top:valid?top:[],more,alternatives:options,
    caution:false,partial:valid&&notices.some(r=>!r.full),
    benefits:active,...(ctx.priced&&process.env.GUEST_FIRST_MIN_CENTS==='20000'?{minimumCents:20000}:{})};
}
