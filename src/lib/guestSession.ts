// Sesión exclusiva de la tienda de invitados. El navegador sólo recibe un identificador aleatorio.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {NextRequest} from 'next/server';
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';
import {verifyAuth,isAdmin} from './auth';

type DB=Pick<Pool,'execute'>;
export const cookie165='__Secure-cpf-cuenta';
export const accountEnabled=()=>process.env.GUEST_ACCOUNT_V165==='1'&&process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1';
export const age165=30*60;
export const digest=(token:string)=>createHash('sha256').update(token).digest();
export function sessionRef(req:NextRequest){
  const raw=req.cookies.get(cookie165)?.value;
  return raw&&/^[a-f0-9]{64}$/.test(raw)?digest(raw):null;
}
const doc="REGEXP_REPLACE(c.cuit_dni,'[^0-9]','')";
export async function accountRow(db:DB,document:string|number,lock=false){
  // Se cuentan también fichas dadas de baja. Ante duplicidad debe intervenir el ERP.
  const where=typeof document==='number'
    ?doc+"=(SELECT REGEXP_REPLACE(cuit_dni,'[^0-9]','') FROM clientes WHERE id=?)":doc+'=?';
  const [rows]=await db.execute<RowDataPacket[]>(
    "SELECT c.id,c.habilitado,c.razon_social,"+doc+" documento,a.id cuenta,a.password_hash "+
    "FROM clientes c LEFT JOIN clientes_auth a ON a.cliente_id=c.id WHERE "+where+
    " LIMIT 2"+(lock?" FOR SHARE":""),[document]);
  const r=rows[0];
  if(rows.length!==1||!Number.isSafeInteger(r.id)||r.id<1||r.id===2223||
     r.habilitado!==1||String(r.razon_social).toLowerCase().trim()==='administrador'||
     !Number.isSafeInteger(r.cuenta)||r.cuenta<1||!/^\d{7,8}$|^\d{11}$/.test(r.documento)||
     typeof r.password_hash!=='string'||!/^\$2[aby]\$\d\d\$[./a-zA-Z0-9]{53}$/.test(r.password_hash))return null;
  return {id:Number(r.id),doc:String(r.documento),account:Number(r.cuenta),hash:String(r.password_hash)};
}
type Row=NonNullable<Awaited<ReturnType<typeof accountRow>>>;
function binding(key:string,r:Row){
  return createHmac('sha256',key).update(JSON.stringify(['guest/session/165',process.env.GUEST_CART_ORIGIN,
    r.id,r.doc,r.account,r.hash])).digest();
}
export async function issueSession(db:DB,req:NextRequest,key:string,row:Row){
  const token=randomBytes(32).toString('hex');
  const previous=sessionRef(req);
  if(previous)await db.execute('DELETE FROM carrito_sesion_165 WHERE huella=?',[previous]);
  await db.execute('DELETE FROM carrito_sesion_165 WHERE vence<=? LIMIT 50',[Date.now()]);
  await db.execute('INSERT INTO carrito_sesion_165(huella,cliente_id,vinculo,vence) VALUES(?,?,?,?)',
    [digest(token),row.id,binding(key,row),Date.now()+age165*1000]);
  return token;
}
export function classicAccount(req:NextRequest){
  if(!req.cookies.has('auth_user')&&!req.cookies.has('auth_token'))return undefined;
  const {user,authenticated}=verifyAuth(req);
  return authenticated&&user&&user.authenticatedByPassword===true&&!isAdmin(user)&&
    Number.isSafeInteger(user.id)&&user.id>0&&user.id!==2223?user:null;
}
export async function activeAccount(db:DB,req:NextRequest,key:string,lock=false){
  if(!accountEnabled()||key.length<32||req.cookies.has('prospecto_token'))return null;
  const prior=classicAccount(req),ref=sessionRef(req);
  if(prior===null||(!ref&&!prior))return null;
  await requireGuestLab(db);
  if(!ref){
    if(!prior||req.cookies.has(cookie165))return null;
    const row=await accountRow(db,prior.id,lock);
    return row&&row.id===prior.id&&String(prior.cuil).replace(/\D/g,'')===row.doc?row:null;
  }
  const [sessions]=await db.execute<RowDataPacket[]>(
    'SELECT cliente_id,vinculo,vence FROM carrito_sesion_165 WHERE huella=?'+(lock?' FOR SHARE':''),[ref]);
  const s=sessions[0];
  if(!s||Number(s.vence)<=Date.now()||!Buffer.isBuffer(s.vinculo)||s.vinculo.length!==32)return null;
  const row=await accountRow(db,Number(s.cliente_id),lock);
  return row&&row.id===Number(s.cliente_id)&&(!prior||prior.id===row.id)&&
    timingSafeEqual(binding(key,row),s.vinculo)?row:null;
}
