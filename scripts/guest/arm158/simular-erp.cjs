'use strict';
// 1.5.10 · Simulación del ERP para las pruebas de navegador. No es código del carrito.
// No acepta una réplica, una conexión de la tienda en servicio ni pedidos ajenos al banco.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const {validar,ver,corregir}=require('./validar.cjs');
const {laboratorio,emitir}=require('../arm1510/solicitado.cjs');
async function avisos(pool,order,channel,...stages){
  if(process.env.GUEST_NOTICES_V163==='1')
    await require('../notices163/banco.cjs').probar(pool,order,channel,['received',...stages]);
}

// Disponibilidad para otra cuenta. Ese valor se mide con ambas funciones
// del banco, cuyas implementaciones requieren contraste en el ERP.
async function medir(pool,antes,n,etapa){
  assert.equal(antes.length,20);
  const [ahora]=await pool.query(`SELECT sku,calcular_stock_fisico(sku)-calcular_stock_comprometido(sku) disponible
    FROM ensayo_stock WHERE sku LIKE 'PROTEC%' ORDER BY sku`);
  const suma=filas=>filas.reduce((acum,r)=>acum+Number(r.disponible),0);
  console.log('Disponibilidad sintética de los 20 códigos para otra cuenta · '+etapa+' · '+suma(ahora)+' unidades · variación '+(suma(ahora)-suma(antes)));
  assert.deepEqual(ahora,finalItems.map(({sku,cantidad},i)=>({sku,disponible:antes[i].disponible-(i<n?cantidad:0)})));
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
    const [lineas]=await cx.execute(`SELECT id,articulo_codigo_interno sku,pedido_id,cantidad_solicitada cantidad FROM pedido_preliminar_detalle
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
    await emitir(cx,preliminar,cliente_id,vendedor_id,lote,definitivo);
    if(process.env.GUEST_NOTICES_V163==='1')
      await require('../../../src/lib/guestNotices.ts').enqueueNotice(cx,preliminar,'conversion');
    await cx.commit();
    return true;
  }catch(e){await cx.rollback();throw e}
  finally{cx.release()}
}

async function probarCompleto(pool,preliminar,canal,verEstado,antes){
  await laboratorio(pool);
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const [dato]=await sql('SELECT cliente_id,revision,huella FROM arm_revision WHERE pedido_id=?',[preliminar]);
  const {cliente_id,revision,huella}=dato;
  const actores=[[11,'ventas'],[12,'administracion']];
  for(const actor of actores)await sql('INSERT INTO arm_validadores(usuario_id,rol,activo) VALUES(?,?,1)',actor);
  const voto=([usuario_id,rol])=>({usuario_id,rol,pedido_id:preliminar,revision,huella,decision:'aprobar',referencia:randomBytes(16).toString('hex'),vence:Date.now()+600000});
  const enviar=async d=>{
    const cx=await pool.getConnection();
    try{return await validar(cx,d)}finally{cx.release()}
  };
  await medir(pool,antes,0,'ingreso');
  assert.equal((await enviar(voto(actores[0]))).estado,'pendiente');
  await avisos(pool,preliminar,canal);
  await medir(pool,antes,0,'una firma');
  const segundo=voto(actores[1]);
  const paralelo=await Promise.all([enviar(segundo),enviar(segundo)]);
  assert.equal(paralelo.filter(r=>r.repetida).length,1);
  const {emision}=paralelo.find(r=>!r.repetida);
  assert.equal(emision.estado,'solicitado');
  await avisos(pool,preliminar,canal,'complete');
  await medir(pool,antes,20,'dos firmas y solicitado único');
  assert.deepEqual(await sql('SELECT id,estado FROM pedidos WHERE cliente_id=?',[cliente_id]),[emision]);
  assert.deepEqual(await sql('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=?',[preliminar]),[{definitivo_id:emision.id}]);
  assert.deepEqual(await sql('SELECT id,habilitado FROM clientes WHERE id=?',[cliente_id]),[{id:cliente_id,habilitado:1}]);
  const [r]=await sql(`SELECT COUNT(*) n,SUM(cantidad_solicitada) unidades,SUM(cantidad_solicitada*precio_unitario) total
      FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? AND pedido_id=?`,[preliminar,emision.id]);
  assert.deepEqual([r.n,Number(r.unidades),Number(r.total)],[20,83,205]);
  assert.equal((await sql('SELECT pedido_id FROM carrito_invitado_acuses WHERE pedido_id=?',[preliminar])).length,1);
  await verEstado('completo');
  console.log('PASS · 1.5.10 '+canal+' · Tras dos firmas, la segunda concurrente, un único solicitado automático con 20 códigos, 83 unidades y USD 205. Disponibilidad intacta al ingresar y tras la primera firma. Reserva única al emitir.');
}

async function probarParciales(pool,preliminar,canal,verEstado,antes){
  await laboratorio(pool);
  assert(['web','whatsapp'].includes(canal));
  const web=canal==='web',primero=web?992:994,segundo=primero+1;
  const responsables=web?[[8,'ventas'],[9,'administracion']]:[[6,'administracion'],[7,'ventas']];
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const [dato]=await sql('SELECT cliente_id,revision,huella FROM arm_solicitudes WHERE pedido_id=? AND canal=?',[preliminar,canal]);
  const {cliente_id:cliente,revision}=dato;
  let {huella}=dato;
  const acuse=()=>sql('SELECT cart_id,huella,pedido_id FROM carrito_invitado_acuses WHERE cliente_id=?',[cliente]);
  const original=await acuse();
  assert.equal(original.length,1);
  assert.equal(original[0].pedido_id,preliminar);
  const aprobar=async([usuario_id,rol])=>{
    const cx=await pool.getConnection();
    try{
      const actor={pedido_id:preliminar,revision,huella,usuario_id,rol};
      assert.equal((await ver(cx,actor)).lineas.length,20);
      return await validar(cx,{...actor,decision:'aprobar',referencia:randomBytes(16).toString('hex'),vence:Date.now()+600000});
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
  await medir(pool,antes,0,'ingreso');
  if(!web){
    const cx=await pool.getConnection();
    try{
      const [usuario_id,rol]=responsables[0];
      const actor={pedido_id:preliminar,revision,huella,usuario_id,rol};
      const nuevo=await corregir(cx,actor,{contact:'Contacto de prueba corregido'});
      assert.notEqual(nuevo.huella,huella);
      await assert.rejects(ver(cx,actor));
      huella=nuevo.huella;
      assert.equal((await ver(cx,{...actor,huella})).ficha.contact,'Contacto de prueba corregido');
      await comprobar(0);
    }finally{cx.release()}
  }
  await assert.rejects(habilitar(),{code:'ER_SIGNAL_EXCEPTION'});
  await assert.rejects(parte1(),/Falta aprobación o habilitación/);
  assert.equal((await aprobar(responsables[0])).estado,'pendiente');
  await avisos(pool,preliminar,canal);
  await medir(pool,antes,0,'una firma');
  await assert.rejects(habilitar(),{code:'ER_SIGNAL_EXCEPTION'});
  await assert.rejects(parte1(),/Falta aprobación o habilitación/);
  await comprobar(0);
  // Una diferencia de precio impide convertir pero no impide el alta.
  // Restaurar luego el precio original. No sustituir el precio aceptado.
  const [ultimo]=await sql("SELECT precio_venta FROM articulos WHERE codigo_interno='PROTEC20'");
  await sql("UPDATE articulos SET precio_venta=precio_venta+0.01 WHERE codigo_interno='PROTEC20'");
  try{
    const resultado=await aprobar(responsables[1]);
    assert.equal(resultado.estado,'aprobado');
    assert.equal(resultado.emision.estado,'retenido');
    assert.deepEqual(await sql('SELECT habilitado FROM clientes WHERE id=?',[cliente]),[{habilitado:1}]);
    await comprobar(0);
    await medir(pool,antes,0,'dos firmas y retención');
    await avisos(pool,preliminar,canal,'retained');
    await verEstado('aprobado');
  }finally{
    await sql("UPDATE articulos SET precio_venta=? WHERE codigo_interno='PROTEC20'",[ultimo.precio_venta]);
  }
  const reintentos=await Promise.all([parte1(),parte1()]);
  assert.deepEqual(reintentos.sort(),[false,true]);
  await comprobar(12);
  await medir(pool,antes,12,'primera tanda');
  await avisos(pool,preliminar,canal,'retained','partial');
  await verEstado('parcial');
  await assert.rejects(convertir(pool,preliminar,segundo,codigos.slice(11)),/renglones procesados/);
  // El artículo ya procesado se agota. En el segundo grupo se agota el último
  // renglón y se comprueba que toda esa operación revierte, incluidos los vínculos.
  const stock=async(sku,fisico)=>sql('UPDATE ensayo_stock SET fisico=? WHERE sku=?',[fisico,sku]);
  const [a,b]=await sql("SELECT sku,fisico FROM ensayo_stock WHERE sku IN ('PROTEC01','PROTEC20') ORDER BY sku");
  try{
    await stock(a.sku,0);await stock(b.sku,0);
    await assert.rejects(parte2(),{code:'ER_SIGNAL_EXCEPTION'});
    await avisos(pool,preliminar,canal,'retained','partial');
    await comprobar(12);
    await stock(b.sku,b.fisico);
    assert.equal(await parte2(),true);
    assert.equal(await parte2(),false);
    assert.equal(await parte1(),false);
    await comprobar(20);
    await avisos(pool,preliminar,canal,'retained','partial','complete');
    await verEstado('completo');
  }finally{
    await stock(a.sku,a.fisico);await stock(b.sku,b.fisico);
  }
  await comprobar(20);
  await medir(pool,antes,20,'segunda tanda');
  console.log('PASS · 1.5.10 '+canal+' · ERP simulado. Dos aprobaciones y cliente habilitado. Precio distinto retiene el preliminar sin comprometer stock. 12 códigos (49 unidades, USD 120) + 8 (34 unidades, USD 85). Dos definitivos, un preliminar, un acuse sin duplicados.');
  console.log('PASS · '+canal+' · Reintento concurrente, reversión por falta de stock y consulta desde el navegador. Total de 83 unidades y USD 205.');
}

// La recarga debe recuperar el acuse en el navegador, no sólo en una consulta SQL.
async function recargarEstado(page,action,id,estado,abrir){
  const [stage,procesadas,texto]={
    aprobado:['approved',0,/aprobaron tus datos/],
    parcial:['partial',12,/12 de 20/],
    completo:['processed',20,/procesamos todos los códigos/]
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

module.exports={convertir,probarCompleto,probarParciales,recargarEstado};
