import {createHash} from 'node:crypto';
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {activeList,guestRows,isGuestSku,project,type GuestProduct} from './guestCatalog';
import {catalogIndex} from './catalogIndex';
import {buscar,classify,type Query,type SearchItem} from './catalogSearch';
import type {BrowseInfo,BrowseQuery} from './guestBrowse';

type DB=Pick<Pool,'execute'>;
type PageRequest=Query & BrowseQuery & {cursor?:string; seleccion:string[]; diseno?:string};
const browseEnabled=()=>process.env.GUEST_BROWSE_V164==='1'&&process.env.GUEST_QUICK_V160==='1';
const designsEnabled=()=>process.env.NEXT_PUBLIC_GUEST_DESIGNS_V158==='1';
const pageSize=24;
export function parseSearch(input:unknown):PageRequest|null {
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const v=input as Record<string,unknown>;
  const allowed=['q','tipo','marca','modelo','familia','cursor','seleccion'];
  if(designsEnabled())allowed.push('diseno');
  const explore=browseEnabled()&&v.explorar===true;
  const quick=process.env.GUEST_QUICK_V160==='1'&&v.rapido===true;
  if(explore)allowed.push('explorar');
  if(quick)allowed.push('rapido');
  if(explore||quick){
    allowed.push('filtroMarca','filtroModelo','abrir','filtroDiseno');
    if(v.filtroDiseno!==undefined&&(typeof v.filtroDiseno!=='string'||!/^[a-f0-9]{32}$/.test(v.filtroDiseno)))return null;
    for(const field of [v.filtroMarca,v.filtroModelo]){
      if(field!==undefined&&(typeof field!=='string'||!field.trim()||field.length>255||/[\u0000-\u001f]/.test(field)))return null;
    }
    if(v.abrir!==undefined&&(typeof v.abrir!=='string'||!/^[a-f0-9]{32}$/.test(v.abrir)))return null;
  }
  if(Object.keys(v).some(k=>!allowed.includes(k)) || typeof v.q!=='string')return null;
  for(const k of allowed.slice(0,5)){
    const value=v[k];
    if(value!==undefined && (typeof value!=='string'||value.length>(k==='familia'?255:120)||/[\u0000-\u001f]/.test(value)))return null;
  }
  if(v.diseno!==undefined&&(typeof v.diseno!=='string'||!/^[a-f0-9]{32}$/.test(v.diseno)||
    typeof v.familia!=='string'||!v.familia.trim()))return null;
  if(v.cursor!==undefined && (typeof v.cursor!=='string'||!/^[a-f0-9]{64}\.[A-Z0-9]{7,30}$/.test(v.cursor)))return null;
  if(v.seleccion===undefined)v.seleccion=[];
  if(!Array.isArray(v.seleccion)||v.seleccion.length>250||!v.seleccion.every(isGuestSku)||new Set(v.seleccion).size!==v.seleccion.length)return null;
  return v as PageRequest;
}

export class StalePage extends Error {}
const hash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

// Una sola edición por conexión/pool. No se guardan consultas, selecciones,
// permisos ni stock. Cualquier cambio de precio, texto, foto o visibilidad
// invalida la proyección masiva. Cada consulta vuelve a verificar las fuentes.
type List=Awaited<ReturnType<typeof activeList>>;
function projectRows(rows:RowDataPacket[],list:List,priced:boolean,identify:boolean,
  designKey?:(family:string,id:number)=>string){
  const itemOf=new Map<string,number>();
  const index=new Map<string,GuestProduct>();
  const seen=new Set<string>();
  for(const r of rows){
    if(!isGuestSku(r.sku)||seen.has(r.sku))throw Error('Identidad no unívoca');
    seen.add(r.sku);
    const ref=list.prices.get(r.sku);
    if(!ref||ref.cents!==Number(r.unit_cents)||ref.step!==Number(r.step))continue;
    const product=project(r,priced);
    if(product){
      if(designKey)product.designKey=designKey(product.category,Number(r.item_id));
      index.set(product.sku,product);
      if(identify)itemOf.set(product.sku,Number(r.item_id));
    }
  }
  const all=[...index.values()];
  return {itemOf,index,all};
}
type Snapshot={
  key:string; base:ReturnType<typeof projectRows>; edition:string; revision:string;
  candidates:SearchItem[]; visible:Map<string,GuestProduct>; groups:string[];
};
const cache=new WeakMap<DB,Snapshot>();

export async function searchGuestPage(db:DB,query:PageRequest,priced:boolean){
  const reuse=process.env.GUEST_CATALOG_V154==='1';
  const list=await activeList(db,false,reuse);
  const [rows]=await db.execute<RowDataPacket[]>(guestRows+' ORDER BY a.codigo_interno ASC LIMIT 10001',['']);
  if(rows.length>10000)throw Error('Revisar volumen de catálogo');
  const withSheets=process.env.GUEST_ERP_SHEETS==='1';
  const withGallery=withSheets&&process.env.GUEST_GALLERY_V153==='1';
  const withDesigns=designsEnabled();
  const quick=process.env.GUEST_QUICK_V160==='1'?await import('./guestQuick'):undefined;
  const key=reuse?hash([list.tag,priced,withSheets,withGallery,withDesigns,!!quick,rows]):'';
  const priorPage=reuse?cache.get(db):undefined;
  const cached=priorPage?.key===key?priorPage:undefined;
  const base=cached?.base??projectRows(rows,list,priced,withSheets||withDesigns,quick?.guestDesignKey);
  const {itemOf,all}=base;
  const sheets=withSheets?await (await import('./guestSheets')).readSheets(db,itemOf.values(),
    withGallery?(await import('./guestImages')).guestImages:undefined):null;
  // Una única fuente de contenido. Al activar las fichas del ERP, el archivo de prueba
  // por código queda fuera de la búsqueda de invitados, aun si sigue configurado.
  const rules=sheets?null:catalogIndex();
  const edition=sheets?.edition??rules!.edition;
  let snapshot=cached;
  if(!snapshot||snapshot.edition!==edition){
    const scope=sheets?[withGallery?'153':'152',edition,[...itemOf]]:edition;
    const revision=hash(['151',list.tag,withDesigns?['158',scope,[...itemOf]]:scope,priced,all]);
    const visible=withGallery?new Map<string,GuestProduct>():base.index;
    const candidates=all.map(p=>{
      const sheet=sheets?.entries.get(itemOf.get(p.sku)!);
      if(sheets&&!sheet)throw Error('Lectura incompleta de fichas');
      if(withGallery)visible.set(p.sku,{...p,image:sheet?.image??null});
      const item=sheet?{...p,commercial:sheet.commercial,synonyms:sheet.synonyms}:rules!.apply(p);
      return reuse?{...item,kind:classify(item)}:item;
    });
    const groups=[...new Set(all.map(p=>p.category))];
    snapshot={key,base,edition,revision,candidates,visible,groups};
    if(reuse)cache.set(db,snapshot);
  }
  const {revision,candidates,visible:index,groups}=snapshot;
  const filters=[revision,query.q,query.tipo,query.marca,query.modelo,query.familia];
  if(query.diseno)filters.push(query.diseno);
  const [prior,last]=query.cursor?.split('.')??[];
  const stock=new Map<string,boolean>();
  async function check(keys:string[]){
    const ids=keys.filter(k=>!stock.has(k)&&index.has(k));
    if(!ids.length)return;
    const [values]=await db.execute<RowDataPacket[]>(
      'SELECT codigo_interno AS sku, calcular_stock_fisico(codigo_interno) - calcular_stock_comprometido(codigo_interno) AS libre FROM articulos WHERE codigo_interno IN ('+ids.map(()=>'?').join(',')+')',ids);
    for(const row of values){
      const p=index.get(row.sku);
      if(p)stock.set(p.sku,Number(row.libre)>=p.step);
    }
  }
  // La lista de diseños se compone en el servidor a partir de la misma
  // edición publicada y la disponibilidad real, antes de paginar los modelos.
  const strip=withDesigns&&query.familia?
    await (await import('./guestDesigns')).guestDesigns(index,itemOf,query.familia,stock,check):undefined;
  const scope=strip?candidates.filter(p=>p.category===query.familia&&
    (!query.diseno||strip.keys.get(itemOf.get(p.sku)!)===query.diseno)):query.diseno?[]:candidates;
  const enhanced=browseEnabled();
  const fast=!!quick&&query.rapido===true;
  const {productos:matches,aclaracion}=buscar(scope,query,enhanced||fast);
  let productos:readonly {sku:string}[]=matches;
  let browse:BrowseInfo|undefined;
  let limit=pageSize;
  if((enhanced&&query.explorar)||fast){
    const {browseAvailable}=await import('./guestBrowse');
    const picked=await browseAvailable(db,matches.map(p=>index.get(p.sku)!),query,stock,check);
    browse=picked.browse;
    productos=picked.result;
    if(query.abrir||(fast&&browse.designs.length===1))limit=120;
    // Incluir también la secuencia de SKU. Cambiar el ranking o la disponibilidad
    // entre páginas fuerza una nueva lectura en lugar de mezclar dos resultados.
    filters.push(fast?'1612':'167',query.filtroMarca,query.filtroModelo,query.filtroDiseno,query.abrir,browse.through,hash(productos.map(p=>p.sku)));
    if(fast)filters.push(hash([!!query.explorar,browse.total,browse.designs.map(d=>[d.key,d.count])]));
  }
  const mark=hash(filters);
  if(prior&&prior!==mark)throw new StalePage();
  const start=last?productos.findIndex(p=>p.sku===last)+1:0;
  if(last&&!start)throw new StalePage();
  const found:GuestProduct[]=[];
  // Un lote pequeño en el caso normal. Si casi todo está agotado, ampliar
  // progresivamente el lote sin hacer una consulta por referencia.
  for(let i=start,size=limit+1;i<productos.length&&found.length<=limit;){
    const batch=productos.slice(i,i+size);
    i+=batch.length;
    size=Math.min(400,size*2);
    await check(batch.map(p=>p.sku));
    for(const p of batch)if(stock.get(p.sku))found.push(index.get(p.sku)!);
  }
  await check(query.seleccion);
  const picks=query.seleccion.flatMap(k=>stock.get(k)?[{...index.get(k)!}]:[]);
  const products=found.slice(0,limit).map(p=>({...p}));
  const next=found.length>limit?mark+'.'+products[limit-1].sku:null;
  const help=quick?await quick.guestQuick(db,{
    family:query.familia??'',selected:query.seleccion,priced,candidates,index,stock,check,
    exact:matches.find(p=>p.sku===query.q.trim().toUpperCase())?.sku,
  }):undefined;
  if(Date.now()>=list.until)throw Error('Publicación vencida');
  const result={revision,products,next,aclaracion,picks,groups:groups.slice(),...(browse?{browse}:{}),
    ...(strip?{designs:strip.options}:{}),...(help?{quick:help}:{})};
  if(!sheets||!withGallery)return result;
  // Solo el contenido de las tarjetas visibles, una vez por ítem en la página.
  // Los sinónimos y todas las referencias internas quedan en el servidor.
  const details:{commercial:string;images:readonly string[]}[]=[];
  const positions=new Map<number,number>();
  const cards=products.map(p=>{
    const id=itemOf.get(p.sku)!;
    if(!positions.has(id)){
      const sheet=sheets.entries.get(id)!;
      positions.set(id,details.length);
      details.push({commercial:sheet.commercial,images:sheet.images??[]});
    }
    return {...p,detail:positions.get(id)!};
  });
  return {...result,products:cards,details};
}
