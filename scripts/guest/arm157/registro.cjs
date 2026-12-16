'use strict';
// 1.5.7 · Sólo en una copia descartable y con una conexión dedicada del responsable.
// El vendedor debe existir antes. Este registro no crea usuarios ni cambia sus reglas.
const assert=require('node:assert/strict');
const {local}=require('../erp/instalar.cjs');
const reservado='ARM – Captación Digital';

async function registrarTecnico(cx,id){
  assert(Number.isSafeInteger(id)&&id>0,'Identificador técnico inválido');
  const [[srv]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline, VERSION() motor, @@global.event_scheduler eventos');
  assert(/^(cpf_carrito_ensayo|(?:prueba|tienda)_[0-9a-f]{16})$/.test(srv.db)&&
    Number(srv.offline)===1&&/^8\./.test(srv.motor)&&['OFF','DISABLED'].includes(srv.eventos),
    'Se requiere una base MySQL 8 de ensayo sin red ni eventos');
  const [[meta]]=await cx.query(`SELECT COUNT(*) n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB'
    AND TABLE_NAME IN ('vendedores','clientes','pedido_preliminar','pedidos','carrito_invitado_tecnico')`);
  assert.equal(Number(meta.n),5,'Faltan tablas de ensayo o InnoDB');
  const [[triggers]]=await cx.query('SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert.equal(Number(triggers.n),0,'La copia debe estar libre de disparadores');
  // Se aplica sólo a la siguiente transacción. No continuar si ya hay una abierta.
  await cx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await cx.beginTransaction();
  try{
    const [prev]=await cx.execute('SELECT id,vendedor_id,activo FROM carrito_invitado_tecnico FOR UPDATE');
    assert(prev.length===0||(prev.length===1&&prev[0].id===1&&Number(prev[0].vendedor_id)===id&&prev[0].activo===1),
      'La copia ya tiene otra reserva o la reserva fue desactivada');
    // La igualdad según la intercalación detecta colisiones. El cotejo binario
    // exige además la grafía exacta, incluidos los acentos y el guion.
    // La visibilidad en informes es una decisión del ERP independiente de la reserva.
    const [rows]=await cx.execute(`SELECT id,
      CAST(CONVERT(nombre USING utf8mb4) AS BINARY)=CAST(CONVERT(? USING utf8mb4) AS BINARY) nombre_exacto
      FROM vendedores WHERE id=? OR nombre=? FOR UPDATE`,[reservado,id,reservado]);
    assert(rows.length===1&&Number(rows[0].id)===id&&rows[0].nombre_exacto===1,
      'Falta un vendedor reservado único con el nombre exacto');
    // Bloquear también los intervalos vacíos hasta finalizar la reserva.
    for(const tabla of ['clientes','pedido_preliminar','pedidos']){
      const [history]=await cx.execute('SELECT 1 FROM '+tabla+' WHERE vendedor_id=? LIMIT 1 FOR SHARE',[id]);
      assert.equal(history.length,0,'El identificador tiene historial en '+tabla);
    }
    if(!prev.length){
      const [result]=await cx.execute('INSERT INTO carrito_invitado_tecnico (id,vendedor_id,activo) VALUES (1,?,1)',[id]);
      assert.equal(result.affectedRows,1,'No se confirmó la reserva');
    }
    await cx.commit();
    return prev.length?'repetido':'registrado';
  }catch(e){
    await cx.rollback();
    throw e;
  }
}

async function main(){
  const [action,raw]=process.argv.slice(2);
  assert(process.argv.length===4&&action==='--registrar'&&/^[1-9][0-9]*$/.test(raw)&&
    Number.isSafeInteger(Number(raw))&&String(Number(raw))===raw);
  const cx=await local();
  try{console.log(await registrarTecnico(cx,Number(raw)))}
  finally{await cx.end()}
}
module.exports={registrarTecnico};
if(require.main===module)main().catch(()=>{
  console.error('Reserva sin confirmar. Revisar el ID, la réplica y sus registros antes de continuar.');
  process.exitCode=1;
});
