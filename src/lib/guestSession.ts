// Sesión exclusiva de la tienda de invitados. El navegador sólo recibe un identificador aleatorio.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {NextRequest} from 'next/server';
import type {Pool,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';
import {accountEnabled} from './armMode';
import {replicaMode} from './erp168';
import {event1611} from './erpTransport168';
import {verifyAuth,isAdmin} from './auth';

type DB=Pick<Pool,'execute'>;
export const cookie165='__Secure-cpf-cuenta';
export {accountEnabled} from './armMode';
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
// El proceso privado recibe sólo la huella. Su acuse es obligatorio incluso si
// la sesión local se creó correctamente. No invocarlo con bloqueos de MySQL.
async function notify(action:'login'|'logout',ref:Buffer){
  const r=await event1611({action,session:ref.toString('hex')});
  if(!r||typeof r!=='object'||!('ok' in r)||r.ok!==true||Object.keys(r).length!==1)
    throw Error('SESSION');
}
async function remove(db:DB,ref:Buffer){
  const [deleted]=await db.execute<ResultSetHeader>('DELETE FROM carrito_sesion_165 WHERE huella=?',[ref]);
  return deleted.affectedRows===1;
}
export async function closeSession(db:DB,ref:Buffer){
  // Sin la fila local tampoco se puede resolver el vínculo si falla el aviso de baja.
  if(await remove(db,ref)&&replicaMode())await notify('logout',ref);
}
export async function issueSession(db:DB,req:NextRequest,key:string,row:Row){
  const token=randomBytes(32).toString('hex');
  const previous=sessionRef(req);
  const replaced=previous&&await remove(db,previous)?previous:null;
  // En réplica no barrer huellas ajenas sin notificar la baja. Recoger una
  // vencida por acceso, con bloqueo acotado. La validez se controla al resolver.
  let expired:Buffer|undefined;
  if(replicaMode()){
    const [rows]=await db.execute<RowDataPacket[]>(
      'SELECT huella FROM carrito_sesion_165 WHERE vence<=? ORDER BY vence LIMIT 1 FOR UPDATE SKIP LOCKED',[Date.now()]);
    if(rows[0]&&await remove(db,rows[0].huella))expired=rows[0].huella;
  }else await db.execute('DELETE FROM carrito_sesion_165 WHERE vence<=? LIMIT 50',[Date.now()]);
  await db.execute('INSERT INTO carrito_sesion_165(huella,cliente_id,vinculo,vence) VALUES(?,?,?,?)',
    [digest(token),row.id,binding(key,row),Date.now()+age165*1000]);
  return {token,replaced,expired};
}
export async function bindCommittedSession(db:DB,issued:Awaited<ReturnType<typeof issueSession>>){
  const ref=digest(issued.token);
  let attempted=false;
  try{
    // La fila vencida ya fue eliminada. Una caída al notificar su baja no
    // debe bloquear el ingreso de otra cuenta ajena a esa sesión.
    if(issued.expired)await notify('logout',issued.expired).catch(()=>undefined);
    if(issued.replaced)await notify('logout',issued.replaced);
    attempted=true;
    await notify('login',ref);
  }catch{
    // Un corte puede ocurrir después de vincular. Invalidar la fila y avisar
    // al conector antes de devolver el error, sin entregar ni reusar la cookie.
    try{await remove(db,ref)}
    finally{if(attempted)await notify('logout',ref)}
    throw Error('SESSION');
  }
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
    if(!prior||req.cookies.has(cookie165)||replicaMode())return null;
    const row=await accountRow(db,prior.id,lock);
    return row&&row.id===prior.id&&String(prior.cuil).replace(/\D/g,'')===row.doc?row:null;
  }
  const [sessions]=await db.execute<RowDataPacket[]>(
    'SELECT cliente_id,vinculo,vence FROM carrito_sesion_165 WHERE huella=?'+(lock?' FOR SHARE':''),[ref]);
  const s=sessions[0];
  if(!s)return null;
  if(Number(s.vence)>Date.now()&&Buffer.isBuffer(s.vinculo)&&s.vinculo.length===32){
    const row=await accountRow(db,Number(s.cliente_id),lock);
    if(row&&row.id===Number(s.cliente_id)&&(!prior||prior.id===row.id)&&
      timingSafeEqual(binding(key,row),s.vinculo))return row;
  }
  // En una transacción sólo se deniega el acceso. El siguiente control fuera
  // de ella revoca también la huella vencida o invalidada por cambio de cuenta.
  if(!lock&&replicaMode())await closeSession(db,ref);
  return null;
}
