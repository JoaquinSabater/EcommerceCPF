'use strict';
// Ensayo únicamente. Rechaza bases con red, disparadores, nombres no previstos o estructuras ambiguas.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const necesarios = {
  clientes: 'id habilitado razon_social Distribuidor contenidoEspecial vendedor_id',
  clientes_auth: 'id cliente_id promocion_pedidos_count',
  vendedores: 'id',
  pedidos: 'id cliente_id remito_id',
  remitos: 'id pedido_id cliente_id tipo_remito estado',
  articulos: 'codigo_interno item_id marca_id modelo precio_venta ubicacion es_pesificado',
  items: 'id nombre subcategoria_id de_a_10 disponible',
  item_detalle: 'item_id contenido_especial foto_portada foto1_url',
  marcas: 'id nombre', subcategorias: 'id nombre categoria_principal_id', categorias_principales: 'id',
  promociones: 'activa fecha_inicio fecha_fin descuento_percent max_pedidos_por_cliente',
  pedido_preliminar: 'id cliente_id vendedor_id prospecto_id observaciones_generales',
  pedido_preliminar_detalle: 'id pedido_preliminar_id articulo_codigo_interno cantidad_solicitada precio_unitario'
};
async function validar(cx, automatico=false) {
  const [[srv]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline, VERSION() motor, @@global.event_scheduler eventos');
  assert(srv.db==='cpf_carrito_ensayo'||(automatico && /^(prueba|tienda)_[0-9a-f]{16}$/.test(srv.db)), 'Base fuera de ensayo');
  assert(Number(srv.offline)===1 && ['OFF','DISABLED'].includes(srv.eventos),'Desactivar TCP y eventos en la instancia descartable');
  assert(/^8\./.test(srv.motor),'Usar MySQL 8 de laboratorio');
  const [cols]=await cx.query(`SELECT t.TABLE_NAME tabla, c.COLUMN_NAME campo, t.ENGINE motor
    FROM information_schema.TABLES t JOIN information_schema.COLUMNS c
    ON c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME WHERE t.TABLE_SCHEMA=DATABASE()`);
  const ausentes=[];
  for (const [tabla,campos] of Object.entries(necesarios)){
    const disponibles=new Set(cols.filter(r=>r.tabla===tabla && r.motor==='InnoDB').map(r=>r.campo.toLowerCase()));
    for(const campo of campos.split(' ')) if(!disponibles.has(campo.toLowerCase())) ausentes.push(tabla+'.'+campo);
  }
  const [funciones]=await cx.query(`SELECT ROUTINE_NAME nombre FROM information_schema.ROUTINES
    WHERE ROUTINE_SCHEMA=DATABASE() AND ROUTINE_TYPE='FUNCTION'`);
  for(const f of ['calcular_stock_fisico','calcular_stock_comprometido']){
    if(!funciones.some(r=>r.nombre===f)) ausentes.push(f);
  }
  if(ausentes.length) throw Error('Faltan campos, funciones o InnoDB para '+ausentes.join(', '));
  const [[r]]=await cx.query('SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert(Number(r.n)===0,'La copia de ensayo debe estar aislada y sin disparadores');
  const previos=new Set(cols.filter(c=>c.tabla.startsWith('carrito_invitado_')).map(c=>c.tabla));
  if(previos.has('carrito_invitado_acuses')){
    const acuses=cols.filter(c=>c.tabla==='carrito_invitado_acuses'&&c.motor==='InnoDB');
    const [indices]=await cx.query("SELECT INDEX_NAME nombre,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) campos FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='carrito_invitado_acuses' AND NON_UNIQUE=0 GROUP BY INDEX_NAME");
    assert(['cart_id','cliente_id','huella','pedido_id','creado'].every(n=>acuses.some(c=>c.campo===n))
      && indices.some(i=>i.nombre==='PRIMARY'&&i.campos==='cart_id')&&indices.some(i=>i.campos==='pedido_id'),
      'Acuses preexistentes incompatibles');
  }
  assert([...previos].every(n=>n==='carrito_invitado_acuses'), 'Ya existen objetos de integración. Usar otra copia sin sobrescribirlos');
  return {acuses:previos.has('carrito_invitado_acuses')};
}
async function instalar(cx,automatico=false) {
  const {acuses}=await validar(cx,automatico);
  const files=acuses?['esquema.sql']:['../../guest-orders.sql','esquema.sql'];
  for(const file of files){
    const sentencias=fs.readFileSync(path.join(__dirname,file),'utf8').replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
    for(const sql of sentencias){
      assert(/^(CREATE TABLE |CREATE SQL SECURITY INVOKER VIEW |INSERT INTO )carrito_invitado_/.test(sql));
      await cx.query(sql);
    }
  }
  for(const nombre of ['carrito_invitado_lista_arm','carrito_invitado_habilitacion','carrito_invitado_arm_habilitacion']) await cx.query('SELECT * FROM '+nombre+' LIMIT 0');
  const [tecnicos]=await cx.query('SELECT id,vendedor_id,activo FROM carrito_invitado_tecnico LIMIT 1');
  assert.equal(tecnicos.length,0,'La copia nueva debe iniciar sin vendedor técnico');
}
async function local(){
  const socketPath=process.env.GUEST_TEST_SOCKET;
  assert(socketPath && path.isAbsolute(socketPath) && fs.lstatSync(socketPath).isSocket(),'Falta el socket local de ensayo');
  assert(process.env.GUEST_TEST_USER && process.env.GUEST_TEST_USER!=='root','Usar usuario de ensayo');
  return require('mysql2/promise').createConnection({socketPath,user:process.env.GUEST_TEST_USER,
    password:process.env.GUEST_TEST_PASSWORD, database:'cpf_carrito_ensayo',connectTimeout:4000, multipleStatements:false});
}
async function main(){
  const accion=process.argv[2];
  assert(['--verificar','--instalar'].includes(accion),'Usar --verificar o --instalar');
  const cx=await local();
  try{
    if(accion==='--verificar') await validar(cx);
    else await instalar(cx);
    console.log(accion==='--verificar'?'Contrato mínimo compatible. Sin escrituras.':'Instalación en ensayo finalizada. Catálogo retenido y cero habilitaciones.');
  }finally{await cx.end();}
}
if(require.main===module) main().catch(e=>{console.error(e.code&&e.code!=='ERR_ASSERTION'?e.code:e.message);process.exitCode=1});
module.exports={validar,instalar,local};
