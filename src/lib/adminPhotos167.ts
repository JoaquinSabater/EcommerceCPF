// 1.6.9 · Fotos del ítem desde administración o desde el acceso individual de fotos.
import 'server-only';
import {createHash} from 'node:crypto';
import type {Pool,PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {guestImages} from './guestImages';

const columns={
  cover:'foto_portada',photo:'foto1_url',photo2:'foto2_url',photo3:'foto3_url',photo4:'foto4_url'
} as const;
type Slot=keyof typeof columns;
type Photos=Record<Slot,string|null>;
type View={itemId:number;version:string;photos:Photos};
type DB=Pick<Pool,'execute'>;
const slots=Object.keys(columns) as Slot[];
function fail(code:'MISSING'|'CONFLICT'|'INVALID'):never{
  throw Object.assign(new Error(code),{code});
}
function validateItem(id:number){
  if(!Number.isSafeInteger(id)||id<1||id>9999999999)fail('INVALID');
}

// Una lectura distingue entre ítem inexistente, ítem sin detalle y detalle duplicado.
async function snapshot(db:DB,itemId:number,lock=false){
  const [rows]=await db.execute<RowDataPacket[]>(`SELECT d.item_id AS detail,
    d.foto_portada AS cover,d.foto1_url AS photo,d.foto2_url AS photo2,d.foto3_url AS photo3,d.foto4_url AS photo4
    FROM items i LEFT JOIN item_detalle d ON d.item_id=i.id WHERE i.id=? LIMIT 2`+(lock?' FOR UPDATE':''),[itemId]);
  if(!rows.length)fail('MISSING');
  if(rows.length!==1)fail('CONFLICT');
  const row=rows[0],exists=row.detail!==null;
  // Incluso referencias no publicables o dos formatos equivalentes cambian la versión.
  const version=createHash('sha256').update(JSON.stringify([itemId,exists,...slots.map(k=>row[k])])).digest('hex');
  return {row,exists,version};
}
function view(itemId:number,{row,version}:Awaited<ReturnType<typeof snapshot>>):View{
  // Normalizar por posición para no compactar huecos ni asignar otra foto como portada.
  const url=(photo:unknown)=>guestImages({item_id:itemId,photo}).images[0]??null;
  const ref=/^(?:foto)?([1-4])(?:_url)?$/i.exec(String(row.cover??'').trim());
  return {itemId,version,photos:{
    cover:url(ref?row[slots[Number(ref[1])]]:row.cover),
    photo:url(row.photo),photo2:url(row.photo2),photo3:url(row.photo3),photo4:url(row.photo4)
  }};
}

export async function readPhotos(db:Pool,itemId:number):Promise<View>{
  validateItem(itemId);
  return view(itemId,await snapshot(db,itemId));
}

export type PhotoOperator={actor:number;lock:(cx:PoolConnection)=>Promise<void>};
export async function savePhoto(db:Pool,itemId:number,version:string,slot:string,publicId:string,
    operator?:PhotoOperator):Promise<View>{
  if(operator!==undefined&&(!Number.isSafeInteger(operator.actor)||operator.actor<=0||typeof operator.lock!=='function'))
    fail('INVALID');
  validateItem(itemId);
  if(typeof slot!=='string'||!Object.hasOwn(columns,slot)||
    typeof version!=='string'||!/^[a-f0-9]{64}$/.test(version))fail('INVALID');
  const key=slot as Slot,column=columns[key];
  const prefix='productos/'+itemId+'/'+(key==='cover'?'portada':'galeria')+'/img_';
  if(typeof publicId!=='string'||!publicId.startsWith(prefix)||
    !/^[a-f0-9]{32}$/.test(publicId.slice(prefix.length)))fail('INVALID');

  const cx=await db.getConnection();
  try{
    await cx.beginTransaction();
    // Bloquear primero la fila padre serializa también la primera foto de un ítem sin detalle.
    const [items]=await cx.execute<RowDataPacket[]>('SELECT id FROM items WHERE id=? FOR UPDATE',[itemId]);
    if(!items.length)fail('MISSING');
    const current=await snapshot(cx,itemId,true);
    if(current.version!==version)fail('CONFLICT');
    // La carga pudo demorar. Bloquear y verificar la misma sesión antes de
    // modificar el ítem. El evento se confirma junto con la foto o se revierte.
    if(operator)await operator.lock(cx);
    const [write]=current.exists
      ?await cx.execute<ResultSetHeader>('UPDATE item_detalle SET '+column+'=? WHERE item_id=?',[publicId,itemId])
      :await cx.execute<ResultSetHeader>('INSERT INTO item_detalle (item_id,'+column+') VALUES (?,?)',[itemId,publicId]);
    if(write.affectedRows!==1)fail('CONFLICT');
    const saved=await snapshot(cx,itemId,true);
    if(saved.row[key]!==publicId||current.exists&&slots.some(k=>k!==key&&saved.row[k]!==current.row[k]))fail('CONFLICT');
    const result=view(itemId,saved);
    if(!result.photos[key])fail('CONFLICT');
    if(operator){
      const [event]=await cx.execute<ResultSetHeader>(
        'INSERT INTO fotos_eventos_169 (operador_id,item_id,posicion) VALUES (?,?,?)',[operator.actor,itemId,key]);
      if(event.affectedRows!==1)throw Error('No se pudo registrar el cambio de foto');
    }
    await cx.commit();
    return result;
  }catch(err){
    await cx.rollback();
    if((err as {code?:string})?.code==='ER_DUP_ENTRY')fail('CONFLICT');
    throw err;
  }finally{cx.release()}
}
