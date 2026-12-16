'use strict';
// Carrito 1.5.10. Usa el vínculo nativo por renglón de la copia del ERP.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {local}=require('../erp/instalar.cjs');
async function verificar(cx,automatico=false){
  const [[s]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking localOnly, @@global.event_scheduler eventos, VERSION() motor');
  assert((s.db==='cpf_carrito_ensayo'||(automatico&&/^(prueba|tienda)_[a-f0-9]{16}$/.test(s.db)))&&
    /^8\./.test(s.motor)&&Number(s.localOnly)===1&&['OFF','DISABLED'].includes(s.eventos),'Sólo MySQL aislado, sin red ni eventos');
  const [[t]]=await cx.query('SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert.equal(Number(t.n),0,'Se requiere una copia nueva sin disparadores ajenos');
  const [cols]=await cx.query('SELECT TABLE_NAME tabla,COLUMN_NAME campo,COLUMN_TYPE tipo,EXTRA extra,IS_NULLABLE admiteNulo,COLUMN_DEFAULT inicial FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()');
  const has=(tabla,campo)=>cols.find(c=>c.tabla===tabla&&c.campo===campo);
  for(const [table,names] of Object.entries({clientes:'id prospecto_id habilitado razon_social nombre apellido contacto cuit_dni telefono email vendedor_id domicilio localidad_id condicion_iva_id',
    provincia:'id nombre',localidad:'id nombre provincia_id codigopostal',condiciones_iva:'id descripcion',
    prospectos:'id nombre apellido razon_social cuit telefono email provincia_id vendedor_id convertido',
    vendedores:'id nombre excluir_informes',pedidos:'id cliente_id vendedor_id',pedido_preliminar:'id cliente_id prospecto_id vendedor_id estado estado_preliminar categoria_principal_id',
    pedido_preliminar_detalle:'id pedido_preliminar_id pedido_id estado_detalle articulo_codigo_interno cantidad_solicitada precio_unitario',
    arm_oportunidades:'canal prospecto_id',arm_cierres:'canal por_detalle',arm_atribucion_primera:'pedido_id',carrito_wa_borradores:'serie',
    arm_pedidos_definitivos:'pedido_id definitivo_id',arm_resumen_detalle:'lineas convertidas documentos',
    carrito_invitado_habilitacion:'cliente_id vendedor_id tecnico alta_verificada condiciones_verificadas recompra_verificada',
    carrito_invitado_acuses:'huella'})){
    for(const name of names.split(' '))assert(has(table,name),'Falta '+table+'.'+name);
  }
  const [[links]]=await cx.query("SELECT COUNT(*) n FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='arm_pedidos_definitivos'");
  assert.equal(Number(links.n),1,'Usar las vistas de esta rama en una copia nueva');
  assert(has('clientes','id').extra.includes('auto_increment'),'Revisar alta de cliente');
  const enlace=has('pedido_preliminar_detalle','pedido_id');
  assert(/^(?:bigint|int)(?:\(\d+\))?(?: unsigned)?$/.test(enlace.tipo)&&
    enlace.admiteNulo==='YES'&&enlace.inicial===null&&has('pedido_preliminar','estado').admiteNulo==='YES'&&
    has('pedido_preliminar_detalle','estado_detalle').admiteNulo==='YES',
    'Revisar los campos que deben admitir NULL en la retención');
  const [unique]=await cx.query("SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pedido_preliminar_detalle' AND NON_UNIQUE=0 GROUP BY INDEX_NAME HAVING COUNT(*)=1 AND MAX(COLUMN_NAME)='pedido_id'");
  assert.equal(unique.length,0,'Un pedido definitivo debe admitir varios renglones');
  for(const t of ['arm_oportunidades','arm_cierres'])assert(has(t,'canal').tipo.includes("'web'"),'Preparar las vistas y tablas de esta versión en una copia nueva');
  const [[seller]]=await cx.query('SELECT COUNT(*) n FROM carrito_invitado_tecnico t JOIN vendedores v ON t.vendedor_id=v.id WHERE t.activo=1 AND v.excluir_informes=1');
  assert.equal(Number(seller.n),1,'Revisar vendedor técnico activo y su exclusión de informes individuales antes de ensayar');
}
async function instalar(cx,automatico=false,sembrarAnterior){
  await verificar(cx,automatico);
  for(const q of fs.readFileSync(path.join(__dirname,'alta.sql'),'utf8').replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
    assert(q.startsWith('CREATE TABLE arm_'));
    await cx.query(q);
  }
  if(sembrarAnterior)assert(automatico,'La muestra histórica sólo se carga en el banco efímero');
  await require('./validar.cjs').instalarBloqueo(cx,sembrarAnterior);
  await cx.query('SELECT pedido_id,estado FROM arm_pendientes LIMIT 0');
}
// El generador de datos ficticios también debe aportar un esquema compatible.
async function banco(pool,sembrarAnterior){
  const cx=await pool.getConnection();
  try{
    const [[db]]=await cx.query('SELECT DATABASE() db,@@global.skip_networking offline');
    assert(/^(prueba|tienda)_[a-f0-9]{16}$/.test(db.db)&&Number(db.offline)===1);
    await instalar(cx,true,sembrarAnterior);
  }finally{cx.release()}
  if(process.env.GUEST_NOTICES_V163==='1'){
    await require('../notices163/banco.cjs').instalar(pool);
    await require('../access163/instalar.cjs').banco(pool);
  }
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
