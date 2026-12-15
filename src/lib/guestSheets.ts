// Solo servidor. Una lectura por conjunto de ítems de la lista apta. Sin datos de clientes.
// La revisión editorial puede cambiar por una propuesta pendiente: la edición pública
// depende únicamente del contenido vigente, del respaldo sin ficha y de las fotografías.
import {createHash} from 'node:crypto';
import type {Pool,RowDataPacket} from 'mysql2/promise';

type DB=Pick<Pool,'execute'>;
export type GuestSheet=Readonly<{
  stamp:string; commercial:string; synonyms:readonly string[];
  image?:string|null; images?:readonly string[];
}>;
type SheetStore=Map<number,GuestSheet>;
const stores=new WeakMap<DB,SheetStore>();
const maxCached=1800;
const maxChars=5_000;

function plain(input:unknown,max:number):string {
  if(typeof input!=='string')return '';
  // El texto se representa con React sin HTML. Quitar marcado heredado y controles.
  const clean=input.slice(0,40000).replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  return Array.from(clean).slice(0,max).join('');
}

export function approvedText(current:unknown,legacy:unknown){
  const empty:readonly string[]=Object.freeze([] as string[]);
  if(current==null)return {commercial:plain(legacy,maxChars),synonyms:empty};
  let value:unknown=current;
  if(typeof current==='string'){
    try{value=JSON.parse(current)}catch{value=null}
  }
  // Una ficha dañada no incorpora otro texto ni impide comprar por código.
  if(!value||typeof value!=='object'||Array.isArray(value))return {commercial:'',synonyms:empty};
  const fields=value as {descripcion?:unknown;sinonimos?:unknown};
  const raw=Array.isArray(fields.sinonimos)?fields.sinonimos.slice(0,50):[];
  const synonyms=Object.freeze([...new Set(raw.map(x=>plain(x,120)).filter(Boolean))]);
  return {commercial:plain(fields.descripcion,maxChars),synonyms};
}

// Una sola variable JSON parametrizada evita preparar una sentencia diferente para
// cada tamaño de lote. El catálogo ya filtró identidad, visibilidad, familia y lista.
const join=` FROM JSON_TABLE(?, '$[*]' COLUMNS(item_id BIGINT PATH '$')) ids
  JOIN items i ON i.id=ids.item_id
  LEFT JOIN item_fichas f ON f.item_id=i.id
  LEFT JOIN item_detalle pic ON pic.item_id=i.id
  WHERE COALESCE(pic.contenido_especial,0)=0 AND i.disponible=1 ORDER BY i.id`;
const fallback='CASE WHEN f.actual IS NULL THEN pic.descripcion ELSE NULL END';
const stampSql=(gallery:boolean)=>`SHA2(CAST(JSON_ARRAY(f.actual,${fallback}${gallery?
  ',pic.foto_portada,pic.foto1_url,pic.foto2_url,pic.foto3_url,pic.foto4_url':''}) AS CHAR),256)`;
const photoColumns=',pic.foto_portada AS cover,pic.foto1_url AS photo,pic.foto2_url AS photo2,pic.foto3_url AS photo3,pic.foto4_url AS photo4';
type ReadPhotos=(row:Record<string,unknown>)=>{image:string|null;images:string[]};
class Changed extends Error{}

async function collect(db:DB,ids:number[],photos?:ReadPhotos){
  const entries:SheetStore=new Map(),misses=new Set<number>(),tags=new Map<number,string>();
  let cache=stores.get(db);
  if(!cache){cache=new Map();stores.set(db,cache)}
  const stamp=stampSql(!!photos);
  const [versions]=await db.execute<RowDataPacket[]>(
    'SELECT i.id AS item_id,'+stamp+' AS tag'+join,[JSON.stringify(ids)]);
  if(versions.length!==ids.length)throw new Changed();
  for(const row of versions){
    const id=Number(row.item_id);
    if(!Number.isSafeInteger(id)||id<1||typeof row.tag!=='string'||!/^[a-f0-9]{64}$/.test(row.tag)||tags.has(id))throw new Changed();
    tags.set(id,row.tag);
    const cached=cache.get(id);
    if(cached&&cached.stamp===row.tag&&!!photos===!!cached.images)entries.set(id,cached);
    else misses.add(id);
  }
  if(ids.some(id=>!tags.has(id)))throw new Changed();
  // Recuperar las fichas faltantes en lotes acotados. Una aprobación concurrente
  // nunca combina una huella anterior con un contenido nuevo.
  const changed=[...misses];
  for(let pos=0;pos<changed.length;pos+=400){
    const group=changed.slice(pos,pos+400);
    const [content]=await db.execute<RowDataPacket[]>(
      'SELECT i.id AS item_id,'+stamp+' AS tag,CAST(f.actual AS CHAR) AS approved,'+
      fallback+' AS legacy'+(photos?photoColumns:'')+join,[JSON.stringify(group)]);
    if(content.length!==group.length)throw new Changed();
    for(const row of content){
      const id=Number(row.item_id);
      if(!misses.delete(id)||row.tag!==tags.get(id))throw new Changed();
      const copy=approvedText(row.approved,row.legacy);
      const gallery=photos?.(row);
      const sheet=Object.freeze({stamp:row.tag as string,...copy,
        ...(gallery?{image:gallery.image,images:Object.freeze(gallery.images)}:{})});
      entries.set(id,sheet);
      cache.delete(id);
      if(cache.size>=maxCached)cache.delete(cache.keys().next().value!);
      cache.set(id,sheet);
    }
  }
  if(misses.size)throw new Changed();
  return {entries,edition:createHash('sha256').update(JSON.stringify([...tags])).digest('hex')};
}

export async function readSheets(db:DB,itemIds:Iterable<number>,photos?:ReadPhotos){
  const ids=[...new Set(itemIds)].sort((a,b)=>a-b);
  if(ids.some(id=>!Number.isSafeInteger(id)||id<1)||ids.length>10000)throw Error('Identidad de ítem inválida');
  if(!ids.length)return {entries:new Map<number,GuestSheet>(),edition:'empty'};
  try{return await collect(db,ids,photos)}
  catch(e){if(!(e instanceof Changed))throw e;return collect(db,ids,photos)}
}
