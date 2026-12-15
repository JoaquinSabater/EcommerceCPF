'use strict';
// Referencia de ERP exclusivamente para bancos locales efímeros. Sin acceso desde la tienda.
const assert=require('node:assert/strict');

async function laboratorio(cx){
  const [[s]]=await cx.query('SELECT DATABASE() base,@@global.skip_networking offline,@@global.event_scheduler eventos');
  assert.match(s.base,/^(?:prueba|tienda)_[a-f0-9]{16}$/);
  assert.equal(Number(s.offline),1);
  assert(['OFF','DISABLED'].includes(s.eventos));
}

// Se bloquea el stock por código antes de evaluar el lote. Sólo este simulador
// escribe la reserva ficticia y sólo si se generó el solicitado y se vinculó cada línea.
async function emitir(cx,preliminar,cliente,vendedor,lote,definitivo=null){
  await laboratorio(cx);
  assert(lote.length>0&&lote.every(x=>x.pedido_id===null));
  const [existencias]=await cx.query('SELECT sku FROM ensayo_stock WHERE sku IN (?) ORDER BY sku FOR UPDATE',
    [lote.map(x=>x.sku)]);
  if(definitivo===null)await cx.execute('CALL arm158_control(?,?,?)',[preliminar,cliente,vendedor]);
  assert.equal(existencias.length,lote.length);
  const [pedido]=await cx.execute("INSERT INTO pedidos(id,cliente_id,vendedor_id,estado) VALUES(?,?,?,'solicitado')",
    [definitivo,cliente,vendedor]);
  const destino=definitivo??pedido.insertId;
  assert(Number.isSafeInteger(destino)&&destino>0);
  for(const l of lote){
    const [r]=await cx.execute('UPDATE pedido_preliminar_detalle SET pedido_id=? WHERE id=? AND pedido_preliminar_id=? AND pedido_id IS NULL',
      [destino,l.id,preliminar]);
    assert.equal(r.affectedRows,1);
    const [reserva]=await cx.execute('UPDATE ensayo_stock SET comprometido=comprometido+? WHERE sku=? AND fisico-comprometido>=?',
      [l.cantidad,l.sku,l.cantidad]);
    assert.equal(reserva.affectedRows,1);
  }
  return destino;
}

// En la transacción de la segunda aprobación, sólo un desvío comercial conocido
// conserva el cliente habilitado y el preliminar intacto. El resto revierte todo.
async function automatico(cx,preliminar,cliente){
  await laboratorio(cx);
  const [rows]=await cx.execute('SELECT vendedor_id FROM arm_solicitudes WHERE pedido_id=? AND cliente_id=? FOR UPDATE',
    [preliminar,cliente]);
  assert.equal(rows.length,1);
  const [alta]=await cx.execute('UPDATE clientes SET habilitado=1 WHERE id=? AND habilitado=0',[cliente]);
  assert.equal(alta.affectedRows,1);
  const [lote]=await cx.execute(`SELECT id,articulo_codigo_interno sku,pedido_id,cantidad_solicitada cantidad
    FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY id FOR UPDATE`,[preliminar]);
  await cx.query('SAVEPOINT antes_de_emitir');
  try{
    const id=await emitir(cx,preliminar,cliente,rows[0].vendedor_id,lote);
    return {estado:'solicitado',id};
  }catch(e){
    if(e.sqlState!=='45010')throw e;
    await cx.query('ROLLBACK TO SAVEPOINT antes_de_emitir');
    return {estado:'retenido'};
  }
}
module.exports={laboratorio,emitir,automatico};
