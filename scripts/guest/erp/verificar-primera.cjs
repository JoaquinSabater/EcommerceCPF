'use strict';
// 1.5.7 · Sólo metadatos de una réplica aislada. No consulta registros comerciales.
const assert=require('node:assert/strict');
const {local}=require('./instalar.cjs');
const columns=['clientes','pedido_preliminar','pedidos','remitos'];
async function verificarPrimera(cx,{tecnico=false}={}){
  assert.equal(typeof tecnico,'boolean');
  const [[srv]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert(srv.db==='cpf_carrito_ensayo'&&Number(srv.offline)===1&&['OFF','DISABLED'].includes(srv.eventos),
    'Usar la réplica aislada de ensayo, con TCP y eventos desactivados');
  const [rows]=await cx.query(`SELECT t.TABLE_NAME tabla, t.ENGINE motor, c.IS_NULLABLE admite, p.IS_NULLABLE prospecto
    FROM information_schema.TABLES t LEFT JOIN information_schema.COLUMNS c
    ON c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME AND c.COLUMN_NAME='vendedor_id'
    LEFT JOIN information_schema.COLUMNS p
    ON p.TABLE_SCHEMA=t.TABLE_SCHEMA AND p.TABLE_NAME=t.TABLE_NAME AND p.COLUMN_NAME='prospecto_id'
    WHERE t.TABLE_SCHEMA=DATABASE() AND t.TABLE_NAME IN ('clientes','pedido_preliminar','pedidos','remitos')`);
  const [[triggers]]=await cx.query(`SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()`);
  function estado(tabla,campo){
    const row=rows.find(r=>r.tabla===tabla);
    if(!row||row.motor!=='InnoDB')return 'tabla ausente o incompatible';
    if(row[campo]==='YES')return 'admite NULL';
    if(row[campo]==='NO')return 'obligatorio';
    return 'columna ausente';
  }
  const vendedor_id=Object.fromEntries(columns.map(tabla=>[tabla,estado(tabla,'admite')]));
  const prospecto_id=Object.fromEntries(['clientes','pedido_preliminar'].map(tabla=>[tabla,estado(tabla,'prospecto')]));
  const motivos=[];
  for(const [tabla,valor] of Object.entries(vendedor_id)){
    if(valor==='admite NULL'||(tecnico&&valor==='obligatorio'))continue;
    if(valor==='columna ausente'&&(tabla==='remitos'||(!tecnico&&tabla==='pedidos')))continue;
    motivos.push(tabla+'.vendedor_id — '+valor);
  }
  if(!['admite NULL','obligatorio'].includes(prospecto_id.clientes))
    motivos.push('clientes.prospecto_id — '+prospecto_id.clientes);
  if(prospecto_id.pedido_preliminar!=='admite NULL')
    motivos.push('pedido_preliminar.prospecto_id — '+prospecto_id.pedido_preliminar+'. El preliminar del cliente requiere NULL.');
  if(Number(triggers.n)!==0)motivos.push('La réplica tiene disparadores.');
  return {modo:tecnico?'tecnico':'sin_vendedor',vendedor_id,prospecto_id,disparadores:Number(triggers.n),
    bloqueo:motivos.length>0,motivos,
    pendiente:'Verificar reglas de alta, permisos, pedido definitivo, conciliación, despacho, pase, comisiones e informes en la réplica.'+
      (tecnico?' Verificar el ID técnico reservado y su exclusión de cartera y liquidaciones.':'')+
      (vendedor_id.pedidos==='columna ausente'?' Mis Pedidos consulta pedidos.vendedor_id. Falta validar la lectura.':'')};
}
async function main(){
  const args=process.argv.slice(2);
  assert(args.length===0||(args.length===1&&args[0]==='--tecnico'));
  const cx=await local();
  try{
    const info=await verificarPrimera(cx,{tecnico:args.length===1});
    console.log(JSON.stringify(info,null,2));
    if(info.bloqueo)process.exitCode=2;
  }finally{await cx.end()}
}
module.exports={verificarPrimera};
if(require.main===module)main().catch(()=>{console.error('No se pudo verificar la estructura de ensayo. Conservar el borrador.');process.exitCode=1});
