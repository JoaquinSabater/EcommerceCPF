// 1.6.9 · Sesión opaca independiente del comprador, del ARM y de administración.
import 'server-only';
import type {NextRequest} from 'next/server';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import bcrypt from 'bcryptjs';
import type {PoolConnection,RowDataPacket} from 'mysql2/promise';
import {db} from '@/data/mysql';

const cookie='__Host-cpf-fotos169';
const lifetime=1800;
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const positive=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>0;
export const photoReply=(status:number,value:unknown)=>Response.json(value,{status,headers:{
  'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'
}});
const denied=()=>photoReply(403,{error:'No pudimos habilitar el acceso. Verificá tus datos o consultá a Sistemas.'});
const expired=()=>photoReply(401,{error:'Ingresá nuevamente para gestionar fotos.'});
export const photoUnavailable=()=>photoReply(503,{error:'No pudimos verificar la sesión. Volvé a intentarlo.'});

function scope(req:NextRequest){
  const origin=process.env.PHOTOS_STAFF_ORIGIN;
  if(process.env.PHOTOS_STAFF_V169!=='1'||process.env.NEXT_PUBLIC_PHOTOS_STAFF_V169!=='1'||
     process.env.ADMIN_PHOTOS_V167!=='1'||process.env.NEXT_PUBLIC_ADMIN_PHOTOS_V167!=='1'||!origin)
    return photoReply(404,{error:'Acceso a fotos no disponible.'});
  const url=new URL(req.url);
  if(url.protocol!=='https:'||url.origin!==origin||
     (req.headers.has('sec-fetch-site')&&req.headers.get('sec-fetch-site')!=='same-origin')||
     ((req.method!=='GET'||req.headers.has('origin'))&&req.headers.get('origin')!==origin))return denied();
  if(['auth_token','auth_user','prospecto_token','__Secure-cpf-cuenta','__Secure-cpf-selection'].some(k=>req.cookies.has(k)))
    return photoReply(403,{error:'Abrí una ventana privada para ingresar únicamente a Fotos.'});
  return origin;
}
function sessionHash(req:NextRequest){
  const raw=req.cookies.get(cookie)?.value;
  return raw&&/^[a-f0-9]{64}$/.test(raw)?digest(raw):null;
}
const validSession=`SELECT s.operador_id AS actor FROM fotos_operadores_169 o
  JOIN fotos_sesiones_169 s ON s.operador_id=o.id
  WHERE s.huella=? AND s.vence>? AND o.activo=1 AND o.clave_hash IS NOT NULL AND o.alta_hash IS NULL`;
type Operator={actor:number;sessionHash:string};
export async function lockPhotoSession(cx:PoolConnection,who:Operator){
  const [rows]=await cx.execute<RowDataPacket[]>(validSession+' AND o.id=? FOR UPDATE',[who.sessionHash,Date.now(),who.actor]);
  if(rows.length!==1||rows[0].actor!==who.actor)throw Object.assign(Error('FORBIDDEN'),{code:'FORBIDDEN'});
}
export async function photoAccess(req:NextRequest):Promise<Response|(Operator&{origin:string})>{
  const origin=scope(req);
  if(origin instanceof Response)return origin;
  const key=sessionHash(req);
  if(!key)return expired();
  try{
    const [rows]=await db.execute<RowDataPacket[]>(validSession,[key,Date.now()]);
    if(rows.length!==1||!positive(rows[0].actor))return expired();
    return {actor:rows[0].actor,origin,sessionHash:key};
  }catch{return photoUnavailable()}
}
function session(raw?:string){
  const res=photoReply(200,{active:!!raw});
  res.headers.set('Set-Cookie',cookie+'='+(raw||'')+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(raw?lifetime:0));
  return res;
}
export async function photoStatus(req:NextRequest){
  if(new URL(req.url).search)return denied();
  const who=await photoAccess(req);
  if(who instanceof Response)return who.status===401?session():who;
  return photoReply(200,{active:true});
}
async function read(req:NextRequest){
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||
    Number(req.headers.get('content-length'))>2048||!req.body)return null;
  const reader=req.body.getReader(),chunks:Uint8Array[]=[];
  let length=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      length+=part.value.byteLength;
      if(length>2048){await reader.cancel();return null}
      chunks.push(part.value);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body&&typeof body==='object'&&!Array.isArray(body)?body:null;
  }catch{return null}finally{reader.releaseLock()}
}
const matches=(value:string,hash:unknown)=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&
  timingSafeEqual(Buffer.from(digest(value),'hex'),Buffer.from(hash,'hex'));

export async function photoSignIn(req:NextRequest){
  const origin=scope(req);
  if(origin instanceof Response)return origin;
  if(new URL(req.url).search||req.method!=='POST')return denied();
  const b=await read(req);
  if(!b)return denied();
  const fields=Object.keys(b);
  if(b.action==='logout'&&fields.length===1){
    const key=sessionHash(req);
    if(key)await db.execute('DELETE FROM fotos_sesiones_169 WHERE huella=?',[key]);
    return session();
  }
  const activate=b.action==='activate';
  const login=typeof b.login==='string'?b.login.trim().toLowerCase():'';
  if((!activate&&b.action!=='login')||fields.length!==(activate?4:3)||!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)||
    typeof b.password!=='string'||b.password.trim().length<12||Buffer.byteLength(b.password)>64||
    (activate&&(typeof b.code!=='string'||!/^[a-f0-9]{48}$/i.test(b.code))))return denied();
  const cx=await db.getConnection();
  try{
    await cx.beginTransaction();
    const [rows]=await cx.execute<RowDataPacket[]>(`SELECT id,activo,clave_hash,alta_hash,alta_vence,intentos,bloqueo_hasta
      FROM fotos_operadores_169 WHERE usuario=? FOR UPDATE`,[login]);
    const r=rows[0],now=Date.now();
    if(rows.length!==1||!positive(r.id)||r.activo!==1||Number(r.bloqueo_hasta)>now){
      await cx.rollback();return denied();
    }
    const valid=activate
      ?!r.clave_hash&&Number(r.alta_vence)>now&&matches(b.code.toLowerCase(),r.alta_hash)
      :!r.alta_hash&&typeof r.clave_hash==='string'&&await bcrypt.compare(b.password,r.clave_hash);
    if(!valid){
      const count=r.intentos+1;
      await cx.execute('UPDATE fotos_operadores_169 SET intentos=?,bloqueo_hasta=? WHERE id=?',
        [count>=5?0:count,count>=5?now+900000:0,r.id]);
      await cx.commit();return denied();
    }
    const hash=activate?await bcrypt.hash(b.password,12):r.clave_hash;
    if(activate&&Number(r.alta_vence)<=Date.now()){await cx.rollback();return denied()}
    const raw=randomBytes(32).toString('hex');
    await cx.execute(`UPDATE fotos_operadores_169 SET clave_hash=?,alta_hash=NULL,alta_vence=NULL,
      intentos=0,bloqueo_hasta=0 WHERE id=?`,[hash,r.id]);
    await cx.execute('DELETE FROM fotos_sesiones_169 WHERE operador_id=?',[r.id]);
    await cx.execute('INSERT INTO fotos_sesiones_169 (huella,operador_id,vence) VALUES (?,?,?)',
      [digest(raw),r.id,Date.now()+lifetime*1000]);
    await cx.commit();
    return session(raw);
  }catch{
    await cx.rollback();
    return photoUnavailable();
  }finally{cx.release()}
}

export async function photoItems(req:NextRequest){
  const who=await photoAccess(req);
  if(who instanceof Response)return who;
  const params=new URL(req.url).searchParams;
  const q=(params.get('q')||'').trim();
  const exact=q.startsWith('#');
  if(params.size!==1||(exact?!/^#[1-9][0-9]{0,9}$/.test(q):q.length<2||q.length>80||/[\x00-\x1f]/.test(q)))
    return photoReply(400,{error:'Buscá por nombre o por # seguido del número de ítem.'});
  const [rows]=await db.execute<RowDataPacket[]>('SELECT id,nombre FROM items WHERE '+
    (exact?'id=?':'LOCATE(LOWER(?),LOWER(nombre))>0')+' ORDER BY nombre,id LIMIT 26',[exact?Number(q.slice(1)):q]);
  if(rows.some(r=>!positive(r.id)||typeof r.nombre!=='string'))return photoUnavailable();
  return photoReply(200,{items:rows.slice(0,25).map(r=>({id:r.id,nombre:r.nombre})),more:rows.length>25});
}
