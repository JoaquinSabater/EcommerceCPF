'use strict';
// 1.5.9 · Simulación manual del ERP para las pruebas de navegador. No es código del carrito.
// No acepta una réplica, una conexión de la tienda en servicio ni pedidos ajenos al banco.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const {validar,ver}=require('./validar.cjs');

async function laboratorio(cx){
  const [[s]]=await cx.query('SELECT DATABASE() base,@@global.skip_networking offline,@@global.event_scheduler eventos');
  assert.match(s.base,/^(?:prueba|tienda)_[a-f0-9]{16}$/);
  assert.equal(Number(s.offline),1);
  assert(['OFF','DISABLED'].includes(s.eventos));
}

// Una acción del operador y sus vínculos se confirman juntos. Repetir la misma
// tanda devuelve false, cambiarle el destino o mezclarla con otra la invalida.
async function convertir(pool,preliminar,definitivo,skus){
  assert([preliminar,definitivo].every(n=>Number.isSafeInteger(n)&&n>0));
  assert(Array.isArray(skus)&&skus.length>0&&new Set(skus).size===skus.length);
  const cx=await pool.getConnection();
  try{
    await laboratorio(cx);
    await cx.beginTransaction();
    const [fichas]=await cx.execute('SELECT cliente_id,vendedor_id FROM arm_solicitudes WHERE pedido_id=? FOR UPDATE',[preliminar]);
    assert.equal(fichas.length,1);
    const {cliente_id,vendedor_id}=fichas[0];
    assert.equal(vendedor_id,901);
    const [lineas]=await cx.execute(`SELECT id,articulo_codigo_interno sku,pedido_id FROM pedido_preliminar_detalle
      WHERE pedido_preliminar_id=? ORDER BY id FOR UPDATE`,[preliminar]);
    const lote=lineas.filter(l=>skus.includes(l.sku));
    assert.deepEqual(lote.map(l=>l.sku).sort(),[...skus].sort());
    const anteriores=lineas.filter(l=>l.pedido_id===definitivo);
    if(anteriores.length){
      assert.deepEqual(anteriores,lote,'Tanda diferente para el mismo definitivo');
      const [registrados]=await cx.execute('SELECT cliente_id,vendedor_id FROM pedidos WHERE id=? FOR SHARE',[definitivo]);
      assert.deepEqual(registrados,[{cliente_id,vendedor_id}]);
      await cx.commit();
      return false;
    }
    assert(lote.every(l=>l.pedido_id===null||l.pedido_id===0),'La tanda contiene renglones procesados');
    const [permisos]=await cx.execute(`SELECT p.estado,c.habilitado FROM arm_pendientes p JOIN clientes c ON c.id=p.cliente_id
      WHERE p.pedido_id=? AND c.id=? AND c.vendedor_id=?`,[preliminar,cliente_id,vendedor_id]);
    assert.equal(permisos.length,1);
    assert(permisos[0].estado==='aprobado'&&permisos[0].habilitado===1,'Falta aprobación o habilitación');
    await cx.execute('INSERT INTO pedidos(id,cliente_id,vendedor_id) VALUES(?,?,?)',[definitivo,cliente_id,vendedor_id]);
    for(const linea of lote){
      const [r]=await cx.execute(`UPDATE pedido_preliminar_detalle SET pedido_id=?
        WHERE id=? AND pedido_preliminar_id=? AND (pedido_id IS NULL OR pedido_id=0)`,[definitivo,linea.id,preliminar]);
      assert.equal(r.affectedRows,1);
    }
    await cx.commit();
    return true;
  }catch(e){await cx.rollback();throw e}
  finally{cx.release()}
}

async function probarParciales(pool,preliminar,canal,verEstado){
  await laboratorio(pool);
  assert(['web','whatsapp'].includes(canal));
  const web=canal==='web',primero=web?992:994,segundo=primero+1;
  const responsables=web?[[8,'ventas'],[9,'administracion']]:[[6,'administracion'],[7,'ventas']];
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const [dato]=await sql('SELECT cliente_id,revision,huella FROM arm_solicitudes WHERE pedido_id=? AND canal=?',[preliminar,canal]);
  const {cliente_id:cliente,revision,huella}=dato;
  const acuse=()=>sql('SELECT cart_id,huella,pedido_id FROM carrito_invitado_acuses WHERE cliente_id=?',[cliente]);
  const original=await acuse();
  assert.equal(original.length,1);
  assert.equal(original[0].pedido_id,preliminar);
  const aprobar=async([usuario_id,rol])=>{
    const cx=await pool.getConnection();
    try{
      const actor={pedido_id:preliminar,revision,huella,usuario_id,rol};
      assert.equal((await ver(cx,actor)).lineas.length,20);
      return (await validar(cx,{...actor,decision:'aprobar',referencia:randomBytes(16).toString('hex'),vence:Date.now()+600000})).estado;
    }finally{cx.release()}
  };
  const habilitar=()=>sql('UPDATE clientes SET habilitado=1 WHERE id=?',[cliente]);
  const codigos=finalItems.map(i=>i.sku);
  const parte1=()=>convertir(pool,preliminar,primero,codigos.slice(0,12));
  const parte2=()=>convertir(pool,preliminar,segundo,codigos.slice(12));
  async function comprobar(n){
    const destinos=n===0?[]:n===12?[primero]:[primero,segundo];
    const filas=await sql(`SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,precio_unitario precio,pedido_id
      FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY sku`,[preliminar]);
    assert.deepEqual(filas.map(f=>[f.sku,Number(f.cantidad),Math.round(Number(f.precio)*100),f.pedido_id||null]),
      finalItems.map((f,i)=>[f.sku,f.cantidad,f.unitCents,i>=n?null:i<12?primero:segundo]));
    for(const destino of destinos){
      const totales=filas.filter(f=>f.pedido_id===destino).reduce(([unidades,centavos],f)=>[
        unidades+Number(f.cantidad),centavos+Number(f.cantidad)*Math.round(Number(f.precio)*100)
      ],[0,0]);
      assert.deepEqual(totales,destino===primero?[49,12000]:[34,8500]);
    }
    assert.deepEqual(await sql('SELECT id,vendedor_id FROM pedidos WHERE cliente_id=? ORDER BY id',[cliente]),
      destinos.map(id=>({id,vendedor_id:901})));
    assert.deepEqual(await sql('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=? AND cliente_id=? ORDER BY definitivo_id',[preliminar,cliente]),
      destinos.map(definitivo_id=>({definitivo_id})));
    assert.deepEqual(await sql('SELECT id FROM pedido_preliminar WHERE cliente_id=?',[cliente]),[{id:preliminar}]);
    assert.deepEqual(await acuse(),original);
    assert.equal((await sql('SELECT id FROM remitos WHERE cliente_id=?',[cliente])).length,0);
  }
  for(const r of responsables)await sql('INSERT INTO arm_validadores(usuario_id,rol,activo) VALUES(?,?,1)',r);
  for(const r of responsables){
    await assert.rejects(habilitar(),{code:'ER_SIGNAL_EXCEPTION'});
    await assert.rejects(parte1(),/Falta aprobación o habilitación/);
    await comprobar(0);
    assert.equal(await aprobar(r),r===responsables[0]?'pendiente':'aprobado');
  }
  await assert.rejects(parte1(),/Falta aprobación o habilitación/);
  await comprobar(0);
  await verEstado('aprobado');
  await habilitar();
  await comprobar(0);
  const reintentos=await Promise.all([parte1(),parte1()]);
  assert.deepEqual(reintentos.sort(),[false,true]);
  await comprobar(12);
  await verEstado('parcial');
  await assert.rejects(convertir(pool,preliminar,segundo,codigos.slice(11)),/renglones procesados/);
  // El artículo ya procesado se agota. En el segundo grupo se agota el último
  // renglón y se comprueba que toda esa operación revierte, incluidos los vínculos.
  const stock=async(sku,fisico)=>sql('UPDATE ensayo_stock SET fisico=? WHERE sku=?',[fisico,sku]);
  const [a,b]=await sql("SELECT sku,fisico FROM ensayo_stock WHERE sku IN ('PROTEC01','PROTEC20') ORDER BY sku");
  try{
    await stock(a.sku,0);await stock(b.sku,0);
    await assert.rejects(parte2(),{code:'ER_SIGNAL_EXCEPTION'});
    await comprobar(12);
    await stock(b.sku,b.fisico);
    assert.equal(await parte2(),true);
    assert.equal(await parte2(),false);
    assert.equal(await parte1(),false);
    await comprobar(20);
    await verEstado('completo');
  }finally{
    await stock(a.sku,a.fisico);await stock(b.sku,b.fisico);
  }
  await comprobar(20);
  console.log('PASS · 1.5.9 '+canal+' · ERP simulado. Dos aprobaciones y habilitación expresa. 12 códigos (49 unidades, USD 120) + 8 (34 unidades, USD 85). Dos definitivos, un preliminar, un acuse sin duplicados.');
  console.log('PASS · '+canal+' · Reintento concurrente, reversión por falta de stock y consulta desde el navegador. Total de 83 unidades y USD 205.');
}

// La recarga debe recuperar el acuse en el navegador, no sólo en una consulta SQL.
async function recargarEstado(page,action,id,estado,abrir){
  const [stage,procesadas,texto]={
    aprobado:['approved',0,/aprobaron tus datos/],
    parcial:['partial',12,/12 de 20/],
    completo:['processed',20,/ya pasó a definitivo/]
  }[estado];
  const [respuesta]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname==='/api/invitado/seleccion'&&
      r.request().method()==='POST'&&r.request().postDataJSON().action===action),
    page.reload()
  ]);
  assert.equal(respuesta.status(),200);
  const datos=await respuesta.json();
  assert.equal(datos.orderId,id);
  assert.equal(datos.stage,stage);
  if(procesadas){
    assert.equal(datos.convertedLines,procesadas);
    assert.equal(datos.totalLines,20);
  }
  if(abrir)await abrir();
  await page.getByText(new RegExp('Pedido preliminar · Nº\\s*'+id+'\\b')).first().waitFor();
  await page.getByText(texto).first().waitFor();
}

module.exports={convertir,probarParciales,recargarEstado};
