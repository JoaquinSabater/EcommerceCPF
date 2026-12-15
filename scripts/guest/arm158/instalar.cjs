'use strict';
// Carrito 1.5.8. Primero la reserva del vendedor técnico, después las barreras.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {local}=require('../erp/instalar.cjs');
async function verificar(cx,automatico=false){
  const [[s]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking localOnly, @@global.event_scheduler eventos, VERSION() motor');
  assert((s.db==='cpf_carrito_ensayo'||(automatico&&/^(prueba|tienda)_[a-f0-9]{16}$/.test(s.db)))&&
    /^8\./.test(s.motor)&&Number(s.localOnly)===1&&['OFF','DISABLED'].includes(s.eventos),'Sólo MySQL aislado, sin red ni eventos');
  const [[t]]=await cx.query('SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert.equal(Number(t.n),0,'Se requiere una copia nueva sin disparadores ajenos');
  const [cols]=await cx.query('SELECT TABLE_NAME tabla,COLUMN_NAME campo,COLUMN_TYPE tipo,EXTRA extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()');
  const has=(tabla,campo)=>cols.find(c=>c.tabla===tabla&&c.campo===campo);
  for(const [table,names] of Object.entries({clientes:'id prospecto_id habilitado razon_social cuit_dni telefono email vendedor_id',
    vendedores:'id nombre excluir_informes', pedidos:'cliente_id vendedor_id pedido_preliminar_id',pedido_preliminar:'id cliente_id prospecto_id vendedor_id',
    arm_oportunidades:'canal prospecto_id',arm_cierres:'canal',arm_atribucion_primera:'pedido_id',carrito_wa_borradores:'serie',
    carrito_invitado_acuses:'huella'})){
    for(const name of names.split(' '))assert(has(table,name),'Falta '+table+'.'+name);
  }
  assert(has('clientes','id').extra.includes('auto_increment'),'Revisar alta de cliente');
  for(const t of ['arm_oportunidades','arm_cierres'])assert(has(t,'canal').tipo.includes("'web'"),'Preparar las vistas y tablas de esta versión en una copia nueva');
  const [[seller]]=await cx.query('SELECT COUNT(*) n FROM carrito_invitado_tecnico t JOIN vendedores v ON t.vendedor_id=v.id WHERE t.activo=1 AND v.excluir_informes=1');
  assert.equal(Number(seller.n),1,'Falta el registro técnico reservado');
  const [keys]=await cx.query("SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pedidos' AND NON_UNIQUE=0 GROUP BY INDEX_NAME HAVING COUNT(*)=1 AND MAX(COLUMN_NAME)='pedido_preliminar_id'");
  assert(keys.length,'Falta una referencia única del pedido al preliminar');
}
async function instalar(cx,automatico=false){
  await verificar(cx,automatico);
  for(const q of fs.readFileSync(path.join(__dirname,'alta.sql'),'utf8').replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
    assert(q.startsWith('CREATE TABLE arm_'));
    await cx.query(q);
  }
  await require('./validar.cjs').instalarBloqueo(cx);
  await cx.query('SELECT pedido_id,estado FROM arm_pendientes LIMIT 0');
}
// Solamente el generador de datos ficticios adapta las columnas de sus propias tablas vacías.
async function banco(pool){
  const cx=await pool.getConnection();
  try{
    const [[db]]=await cx.query('SELECT DATABASE() db,@@global.skip_networking offline');
    assert(/^(prueba|tienda)_[a-f0-9]{16}$/.test(db.db)&&Number(db.offline)===1);
    await cx.query('ALTER TABLE clientes MODIFY email VARCHAR(160)');
    await cx.query('ALTER TABLE pedidos ADD pedido_preliminar_id BIGINT NULL UNIQUE');
    await instalar(cx,true);
  }finally{cx.release()}
}
async function main(){
  const cmd=process.argv[2];
  assert(process.argv.length===3&&['--verificar','--instalar'].includes(cmd));
  const cx=await local();
  try{
    if(cmd==='--verificar')await verificar(cx);else await instalar(cx);
    console.log(cmd==='--verificar'?'Estructura preliminar verificada en lectura.':'Barrera instalada en la réplica de ensayo.');
  }finally{await cx.end()}
}
if(require.main===module)main().catch(e=>{console.error(e.code||'Revisar estructura de ensayo');process.exitCode=1});
module.exports={banco,instalar,verificar};
