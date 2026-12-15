import {createHash} from 'node:crypto';
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {activeList,guestRows,isGuestSku,project,type GuestProduct} from './guestCatalog';
import {catalogIndex} from './catalogIndex';
import {buscar,type Query} from './catalogSearch';

type DB=Pick<Pool,'execute'>;
type PageRequest=Query & {cursor?:string; seleccion:string[]};
const pageSize=24;
export function parseSearch(input:unknown):PageRequest|null {
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const v=input as Record<string,unknown>;
  const allowed=['q','tipo','marca','modelo','familia','cursor','seleccion'];
  if(Object.keys(v).some(k=>!allowed.includes(k)) || typeof v.q!=='string')return null;
  for(const k of allowed.slice(0,5)){
    const value=v[k];
    if(value!==undefined && (typeof value!=='string'||value.length>(k==='familia'?255:120)||/[\u0000-\u001f]/.test(value)))return null;
  }
  if(v.cursor!==undefined && (typeof v.cursor!=='string'||!/^[a-f0-9]{64}\.[A-Z0-9]{7,30}$/.test(v.cursor)))return null;
  if(v.seleccion===undefined)v.seleccion=[];
  if(!Array.isArray(v.seleccion)||v.seleccion.length>250||!v.seleccion.every(isGuestSku)||new Set(v.seleccion).size!==v.seleccion.length)return null;
  return v as PageRequest;
}

export class StalePage extends Error {}
const hash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

// No se guarda el stock entre solicitudes. Ningún cálculo de existencias de SKU
// ajenos al lote en pantalla salvo líneas ya elegidas por el propio visitante.
export async function searchGuestPage(db:DB,query:PageRequest,priced:boolean){
  const list=await activeList(db);
  const [rows]=await db.execute<RowDataPacket[]>(guestRows+' ORDER BY a.codigo_interno ASC LIMIT 10001',['']);
  if(rows.length>10000)throw Error('Revisar volumen de catálogo');
  const withSheets=process.env.GUEST_ERP_SHEETS==='1';
  const withGallery=withSheets&&process.env.GUEST_GALLERY_V153==='1';
  const itemOf=new Map<string,number>();
  const index=new Map<string,GuestProduct>();
  for(const r of rows){
    if(!isGuestSku(r.sku)||index.has(r.sku))throw Error('Identidad no unívoca');
    const ref=list.prices.get(r.sku);
    if(!ref||ref.cents!==Number(r.unit_cents)||ref.step!==Number(r.step))continue;
    const product=project(r,priced);
    if(product){
      index.set(product.sku,product);
      if(withSheets)itemOf.set(product.sku,Number(r.item_id));
    }
  }
  const all=[...index.values()];
  const sheets=withSheets?await (await import('./guestSheets')).readSheets(db,itemOf.values(),
    withGallery?(await import('./guestImages')).guestImages:undefined):null;
  // Una única fuente de contenido. Al activar las fichas del ERP, el archivo de prueba
  // por código queda fuera de la búsqueda de invitados, aun si sigue configurado.
  const rules=sheets?null:catalogIndex();
  const edition=sheets?[withGallery?'153':'152',sheets.edition,[...itemOf]]:rules!.edition;
  const revision=hash(['151',list.tag,edition,priced,all]);
  const mark=hash([revision,query.q,query.tipo,query.marca,query.modelo,query.familia]);
  const [prior,last]=query.cursor?.split('.')??[];
  if(prior&&prior!==mark)throw new StalePage();
  const candidates=all.map(p=>{
    if(!sheets)return rules!.apply(p);
    const sheet=sheets.entries.get(itemOf.get(p.sku)!)!;
    if(withGallery)p.image=sheet.image??null;
    return {...p,commercial:sheet.commercial,synonyms:sheet.synonyms};
  });
  const {productos,aclaracion}=buscar(candidates,query);
  const start=last?productos.findIndex(p=>p.sku===last)+1:0;
  if(last&&!start)throw new StalePage();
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
  const found:GuestProduct[]=[];
  // Un lote pequeño en el caso normal. Si casi todo está agotado, ampliar
  // progresivamente el lote sin hacer una consulta por referencia.
  for(let i=start,size=pageSize+1;i<productos.length&&found.length<=pageSize;){
    const batch=productos.slice(i,i+size);
    i+=batch.length;
    size=Math.min(400,size*2);
    await check(batch.map(p=>p.sku));
    for(const p of batch)if(stock.get(p.sku))found.push(index.get(p.sku)!);
  }
  await check(query.seleccion);
  const picks=query.seleccion.flatMap(k=>stock.get(k)?[index.get(k)!]:[]);
  const products=found.slice(0,pageSize);
  const next=found.length>pageSize?mark+'.'+products[pageSize-1].sku:null;
  if(Date.now()>=list.until)throw Error('Publicación vencida');
  const result={revision,products,next,aclaracion,picks,groups:[...new Set(all.map(p=>p.category))]};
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
