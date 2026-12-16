'use strict';
// 1.6.9 · Provisión individual de Fotos. Ejecutar únicamente desde Sistemas.
// La credencial de activación se entrega por separado y nunca se imprime.
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomBytes}=require('node:crypto');
const day=86400000;
const messages={
  INVALID:'Usá alta o reiniciar con usuario y ruta privada absoluta, o bien estado o baja con usuario únicamente.',
  PATH:'Se requiere un archivo nuevo fuera del proyecto y de cualquier repositorio, en una carpeta privada existente.',
  EXISTS:'El operador ya existe. Consultá su estado antes de decidir si corresponde reiniciar.',
  MISSING:'No se encontró ese operador.',
  CONFIG:'Verificá la configuración de conexión correspondiente al entorno.',
  DB:'No se completó la operación. Verificá la base, la migración y los permisos.',
  UNCERTAIN:'Sin confirmación de la base. Verificá el estado y, si corresponde, reiniciá el acceso antes de entregar una activación.',
};
class Issue extends Error{
  constructor(code){super(messages[code]);this.code=code}
}
function validar(accion,usuario,destino){
  const emite=accion==='alta'||accion==='reiniciar';
  if((!emite&&accion!=='estado'&&accion!=='baja')||
    typeof usuario!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(usuario.trim())||
    (emite?(typeof destino!=='string'||!path.isAbsolute(destino)):destino!==undefined))throw new Issue('INVALID');
  return {emite,nombre:usuario.trim().toLowerCase()};
}
function rutaPrivada(destino){
  try{
    const dir=fs.realpathSync(path.dirname(destino));
    const root=fs.realpathSync(path.resolve(__dirname,'../../..'));
    if(!fs.statSync(dir).isDirectory()||destino.endsWith(path.sep))throw new Issue('PATH');
    for(let p=dir;;p=path.dirname(p)){
      if(p===root||fs.lstatSync(path.join(p,'.git'),{throwIfNoEntry:false}))throw new Issue('PATH');
      if(p===path.dirname(p))break;
    }
    const file=path.join(dir,path.basename(destino));
    if(fs.lstatSync(file,{throwIfNoEntry:false}))throw new Issue('PATH');
    return file;
  }catch{throw new Issue('PATH')}
}
function escribir(ruta,codigo){
  let fd,original;
  const retirar=()=>{
    // Si el archivo fue reemplazado por un tercero se conserva el reemplazo.
    const actual=fs.lstatSync(ruta,{throwIfNoEntry:false});
    if(original&&actual&&actual.dev===original.dev&&actual.ino===original.ino)fs.unlinkSync(ruta);
  };
  try{
    fd=fs.openSync(ruta,'wx',0o600);
    original=fs.fstatSync(fd);
    fs.fchmodSync(fd,0o600);
    fs.writeFileSync(fd,codigo,'ascii');
    fs.fsyncSync(fd);
    return retirar;
  }catch{
    try{retirar()}catch{/* La transacción se revierte. */}
    throw new Issue('PATH');
  }finally{if(fd!==undefined)fs.closeSync(fd)}
}
async function estado(cx,usuario){
  const [rows]=await cx.execute(
    'SELECT id, activo, clave_hash IS NOT NULL AS configurada, alta_hash IS NOT NULL AS pendiente, alta_vence '+
    'FROM fotos_operadores_169 WHERE usuario=?',[usuario]);
  if(!rows.length)return {usuario,id:null,activo:false,estado:'inexistente',vence:null};
  const row=rows[0],activo=Number(row.activo)===1;
  const vence=activo&&Number(row.pendiente)===1?Number(row.alta_vence):null;
  const situacion=!activo?'baja':Number(row.configurada)===1?'activo':vence>Date.now()?'pendiente':'vencido';
  return {usuario,id:Number(row.id),activo,estado:situacion,vence};
}
async function gestionar(pool,accion,usuario,destino){
  const {emite,nombre}=validar(accion,usuario,destino);
  const ruta=emite?rutaPrivada(destino):null;
  let cx,enTransaccion=false,confirmando=false,retirar;
  try{
    cx=await pool.getConnection();
    if(accion==='estado')return await estado(cx,nombre);
    await cx.beginTransaction();
    enTransaccion=true;
    const codigo=emite?randomBytes(24).toString('hex'):null;
    const hash=emite?createHash('sha256').update(codigo,'ascii').digest('hex'):null;
    const vence=emite?Date.now()+day:null;
    let id;
    if(accion==='alta'){
      // La restricción única protege también dos altas concurrentes.
      const [insert]=await cx.execute(
        'INSERT INTO fotos_operadores_169 (usuario,activo,clave_hash,alta_hash,alta_vence,intentos,bloqueo_hasta) '+
        'VALUES (?,1,NULL,?,?,0,0)',[nombre,hash,vence]);
      id=Number(insert.insertId);
    }else{
      const [rows]=await cx.execute('SELECT id FROM fotos_operadores_169 WHERE usuario=? FOR UPDATE',[nombre]);
      if(rows.length!==1)throw new Issue('MISSING');
      id=Number(rows[0].id);
      await cx.execute('UPDATE fotos_operadores_169 SET activo=?,clave_hash=NULL,alta_hash=?,alta_vence=?,'+
        'intentos=0,bloqueo_hasta=0 WHERE id=?',[emite?1:0,hash,vence,id]);
      await cx.execute('DELETE FROM fotos_sesiones_169 WHERE operador_id=?',[id]);
    }
    if(emite)retirar=escribir(ruta,codigo);
    confirmando=true;
    await cx.commit();
    enTransaccion=false;
    return {usuario:nombre,id,activo:emite,estado:emite?'pendiente':'baja',vence};
  }catch(e){
    if(enTransaccion){
      try{await cx.rollback()}catch{cx.destroy();cx=null}
    }
    if(retirar){try{retirar()}catch{throw new Issue('UNCERTAIN')}}
    if(confirmando)throw new Issue('UNCERTAIN');
    if(e instanceof Issue)throw e;
    if(accion==='alta'&&e?.code==='ER_DUP_ENTRY')throw new Issue('EXISTS');
    throw new Issue('DB');
  }finally{cx?.release()}
}
function conexion(env){
  const {DATABASE_NAME:database,DATABASE_USER:user,DATABASE_PASSWORD:password,DATABASE_HOST:host,
    GUEST_CART_ENABLED:modo,GUEST_TEST_SOCKET:socketPath}=env;
  const lab=modo==='1';
  if(!database||!user||user.toLowerCase()==='root'||![undefined,'0','1'].includes(modo)||
    (lab?(!socketPath?.startsWith('/')||database!=='cpf_carrito_ensayo'||host):(!host||!password||socketPath)))
    throw new Issue('CONFIG');
  return {database,user,password,...(lab?{socketPath}:{host}),connectionLimit:1,connectTimeout:5000,multipleStatements:false};
}
async function main(args){
  const [accion,usuario,destino]=args;
  if(args.length>3)throw new Issue('INVALID');
  validar(accion,usuario,destino);
  const config=conexion(process.env);
  const pool=require('mysql2/promise').createPool(config);
  try{
    const r=await gestionar(pool,accion,usuario,destino);
    console.log('Acceso individual de Fotos · '+r.estado+(r.vence?' · vencimiento '+new Date(r.vence).toISOString():''));
  }finally{await pool.end()}
}
module.exports={gestionar};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{
  console.error(e instanceof Issue?e.message:messages.DB);
  process.exitCode=1;
});
