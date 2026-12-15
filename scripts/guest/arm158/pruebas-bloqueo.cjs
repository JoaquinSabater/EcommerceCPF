'use strict';
// Banco descartable. Simula responsables independientes sin crear usuarios ni otorgar permisos.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {listar,ver,validar}=require('./validar.cjs');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  await require('./sembrar.cjs')(pool);
  const {pendingCheckout}=load('@/lib/guestPending');
  const {transaction}=load('@/lib/waDraft');
  const key=ref();
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const one=async(q,args=[])=>{const rows=await sql(q,args);assert.equal(rows.length,1);return rows[0]};
  const run=async(fn,d)=>{const cx=await pool.getConnection();try{return await fn(cx,d)}finally{cx.release()}};
  const blocked=(q,args)=>assert.rejects(sql(q,args),{code:'ER_SIGNAL_EXCEPTION'});
  // Esta réplica sólo incorpora el vínculo por renglón. Los definitivos y los remitos son del ERP.
  assert.equal((await one(`SELECT COUNT(*) n FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN ('pedidos','remitos')`)).n,0);
  assert.equal((await one(`SELECT COUNT(*) n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pedidos' AND COLUMN_NAME='pedido_preliminar_id'`)).n,0);
  const admin={usuario_id:10,rol:'administracion'},sales={usuario_id:20,rol:'ventas'};
  await sql("INSERT INTO arm_validadores(usuario_id,rol,activo) VALUES (10,'administracion',1),(20,'ventas',1),(30,'ventas',0)");
  let seq=0;
  async function nuevo(items=[{sku:'TEST0003',cantidad:100}]){
    ++seq;
    const base='30'+String(seq).padStart(8,'0');
    const suma=[5,4,3,2,7,6,5,4,3,2].reduce((t,p,i)=>t+p*Number(base[i]),0);
    const dv=(11-suma%11)%11;
    if(dv===10)return nuevo(items);
    const profile={business:'Comercio de ensayo',cuit:base+dv,contact:'Contacto de prueba',
      phone:String(1100000040+seq),email:'ensayo'+seq+'@example.invalid',address:'Calle de prueba 123',
      city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000'};
    const visitor={attempt:ref(),subject:ref(),items};
    const exec=body=>transaction(pool,cx=>pendingCheckout(cx,key,visitor,{profile,...body}));
    const {proof,expires}=await exec({action:'guestReview'});
    const {orderId}=await exec({action:'guestConfirm',proof,expires,accepted:true});
    const {cliente_id,revision,estado}=await one('SELECT * FROM arm_pendientes WHERE pedido_id=?',[orderId]);
    assert.equal(estado,'pendiente');
    const doc={pedido_id:orderId,huella:proof,revision};
    const vote=(actor,decision='aprobar')=>({...doc,...actor,decision,referencia:ref(),vence:decision==='aprobar'?Date.now()+120000:null});
    return {doc,cliente_id,orderId,vote,status:()=>exec({action:'guestStatus'})};
  }
  const {doc,cliente_id:id,orderId:p,vote,status}=await nuevo([{sku:'TEST0003',cantidad:100},{sku:'TEST0004',cantidad:10}]);
  assert.equal((await one('SELECT COUNT(*) n FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? AND pedido_id=0',[p])).n,2);
  const enable='UPDATE clientes SET habilitado=1 WHERE id=?';
  const definitive='INSERT INTO pedidos(id,cliente_id,vendedor_id) VALUES(?,?,?)';
  const link='UPDATE pedido_preliminar_detalle SET pedido_id=? WHERE pedido_preliminar_id=? AND articulo_codigo_interno=?';
  const destinations=async()=>(await sql('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=? AND cliente_id=? ORDER BY definitivo_id',[p,id])).map(x=>x.definitivo_id);
  async function progress(expected,count){
    const {orderId,stage,convertedLines,totalLines}=await status();
    assert.deepEqual([orderId,stage,convertedLines,totalLines],[p,expected,count,2]);
  }
  // Simulación del guardado manual en la base efímera. Si falla el enlace
  // se revierte en la misma transacción la cabecera que creó el ERP.
  const convert=(sku='TEST0003',order=910,customer=id,seller=901)=>transaction(pool,async cx=>{
    await cx.execute(definitive,[order,customer,seller]);
    const [updated]=await cx.execute(link+' AND COALESCE(pedido_id,0)=0',[order,p,sku]);
    assert.equal(updated.affectedRows,1);
  });
  async function refused(sku='TEST0003',order=910,customer=id,seller=901){
    await assert.rejects(convert(sku,order,customer,seller),{code:'ER_SIGNAL_EXCEPTION'});
    assert.equal((await one('SELECT COUNT(*) n FROM pedidos WHERE id=?',[order])).n,0);
  }
  assert.equal((await run(listar,admin)).length,1);
  for(const actor of [admin,sales]){
    const result=await run(ver,{...doc,...actor});
    assert(result.ficha&&result.lineas.length===2);
    assert.deepEqual(result.lineas.map(x=>[x.sku,Number(x.cantidad)]),[['TEST0003',100],['TEST0004',10]]);
  }
  await assert.rejects(run(ver,{...doc,...admin,rol:'ventas'}));
  await assert.rejects(run(ver,{...doc,...sales,usuario_id:30}));
  await assert.rejects(run(listar,{...sales,usuario_id:30}));
  await assert.rejects(run(validar,{...vote(admin),revision:2}));
  await assert.rejects(run(validar,{...vote(sales),huella:ref()+ref()}));
  await assert.rejects(run(validar,{...vote(admin),vence:Date.now()-1}));
  await assert.rejects(run(validar,vote(sales,'revocar')));
  await blocked(enable,[id]);
  await refused();
  await blocked('UPDATE clientes SET cuit_dni=NULL WHERE id=?',[id]);
  await blocked('UPDATE clientes SET vendedor_id=1 WHERE id=?',[id]);
  await blocked('UPDATE arm_solicitudes SET revision=revision+1 WHERE pedido_id=?',[p]);
  await blocked('DELETE FROM arm_solicitudes WHERE pedido_id=?',[p]);
  await blocked('UPDATE pedido_preliminar SET cliente_id=38 WHERE id=?',[p]);
  await blocked('UPDATE pedido_preliminar SET vendedor_id=1 WHERE id=?',[p]);
  await blocked('DELETE FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=?',[p]);
  await blocked('UPDATE pedido_preliminar_detalle SET cantidad_solicitada=1 WHERE pedido_preliminar_id=?',[p]);
  await blocked("INSERT INTO pedido_preliminar_detalle(pedido_preliminar_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario) VALUES(?,'TEST0003',1,2)",[p]);

  const first=vote(admin);
  const results=await Promise.all([run(validar,first),run(validar,first)]);
  assert(results.every(s=>s.estado==='pendiente'));
  assert.equal(results.filter(s=>s.repetida).length,1);
  await assert.rejects(run(validar,{...vote(sales),referencia:first.referencia}));
  await assert.rejects(run(validar,{...vote(sales),usuario_id:10}));
  await assert.rejects(run(validar,{...vote(sales),usuario_id:30}));
  await blocked('DELETE FROM arm_validaciones WHERE pedido_id=?',[p]);
  await blocked('UPDATE arm_validaciones SET vence=vence+1 WHERE pedido_id=?',[p]);
  await blocked(enable,[id]);
  await refused();
  assert.equal((await run(validar,vote(sales))).estado,'aprobado');
  await refused();
  assert.deepEqual(await destinations(),[]);
  await sql('UPDATE arm_validadores SET activo=0 WHERE usuario_id=20');
  await blocked(enable,[id]);
  await sql('UPDATE arm_validadores SET activo=1 WHERE usuario_id=20');
  await sql("UPDATE articulos SET precio_venta=2.01 WHERE codigo_interno='TEST0003'");
  await blocked(enable,[id]);
  await sql("UPDATE articulos SET precio_venta=2 WHERE codigo_interno='TEST0003'");
  await sql(enable,[id]);
  await refused('TEST0003',910,id,1);
  await refused('TEST0003',910,38);
  await blocked(link,[9999,p,'TEST0003']);
  await sql("UPDATE articulos SET precio_venta=2.01 WHERE codigo_interno='TEST0003'");
  await refused();
  await sql("UPDATE articulos SET precio_venta=2 WHERE codigo_interno='TEST0003'");
  await sql("UPDATE ensayo_stock SET fisico=10 WHERE sku='TEST0003'");
  await refused();
  await sql("UPDATE ensayo_stock SET fisico=502 WHERE sku='TEST0003'");
  await convert();
  assert.deepEqual(await destinations(),[910]);
  await progress('partial',1);
  // Un dictamen sobre un solo documento no acredita el conjunto, incluso si
  // se marca como íntegro y supera el mínimo. No hay pase ni comisión automática.
  const {prospecto_id}=await one('SELECT prospecto_id FROM arm_solicitudes WHERE pedido_id=?',[p]);
  const sinPase=async()=>{
    const fase=await one('SELECT etapa,convertido FROM arm_bandeja WHERE pedido_id=?',[p]);
    assert.deepEqual(fase,{etapa:'pago_en_revision',convertido:0});
    const atribucion=await sql('SELECT definitivo_id,atribucion,vendedor_comisionable_id FROM arm_atribucion_primera WHERE pedido_id=? ORDER BY definitivo_id',[p]);
    assert.deepEqual(atribucion,(await destinations()).map(definitivo_id=>({definitivo_id,atribucion:'pendiente',vendedor_comisionable_id:null})));
  };
  await sql('INSERT INTO arm_referencias_erp VALUES (910,?,?,?)',[prospecto_id,id,p]);
  await sql(`INSERT INTO arm_primeras_compras
    (prospecto_id,cliente_id,pedido_id,definitivo_id,revision,referencia,estado,mercaderia_centavos_usd,primera,contado,integro)
    VALUES(?,?,?,910,1,?,'conciliado',20000,1,1,1)`,[prospecto_id,id,p,ref()]);
  await sinPase();
  await blocked('UPDATE clientes SET vendedor_id=2 WHERE id=?',[id]);
  await sql('UPDATE pedidos SET vendedor_id=1 WHERE id=910');
  assert.equal((await status()).stage,'review');
  await sql('UPDATE pedidos SET vendedor_id=901 WHERE id=910');
  await progress('partial',1);
  assert.equal((await sql(link+' AND COALESCE(pedido_id,0)=0',[910,p,'TEST0003'])).affectedRows,0);
  await blocked(link,[null,p,'TEST0003']);
  await assert.rejects(run(validar,vote(admin,'revocar')));
  for(const change of ["articulo_codigo_interno='TEST0001'","cantidad_solicitada=20","precio_unitario=2"]){
    await blocked(`UPDATE pedido_preliminar_detalle SET pedido_id=910,${change}
      WHERE pedido_preliminar_id=? AND articulo_codigo_interno='TEST0004'`,[p]);
  }
  // El ERP puede emitir el remito de la primera tanda. Agotado el primer
  // artículo, la comprobación del segundo sólo depende de sus propias existencias.
  await sql('INSERT INTO remitos(id,pedido_id,cliente_id) VALUES(911,910,?)',[id]);
  await sql('UPDATE pedidos SET remito_id=911 WHERE id=910');
  await sql("UPDATE ensayo_stock SET fisico=comprometido WHERE sku IN ('TEST0003','TEST0004')");
  await refused('TEST0004',912);
  assert.deepEqual(await destinations(),[910]);
  await progress('partial',1);
  await sql("UPDATE ensayo_stock SET fisico=502 WHERE sku='TEST0004'");
  await convert('TEST0004',912);
  assert.deepEqual(await destinations(),[910,912]);
  await sql('INSERT INTO arm_referencias_erp VALUES (912,?,?,?)',[prospecto_id,id,p]);
  await sinPase();
  await blocked(link,[912,p,'TEST0003']);
  await progress('processed',2);
  await sql("UPDATE ensayo_stock SET fisico=502 WHERE sku='TEST0003'");
  // La transferencia comercial posterior no debe mover el primer pedido.
  await sql('UPDATE clientes SET vendedor_id=2 WHERE id=?',[id]);
  await sql(definitive,[913,id,2]);
  await sql(definitive,[914,38,1]);
  assert.deepEqual(await destinations(),[910,912]);
  assert.equal((await one('SELECT COUNT(*) n FROM pedidos WHERE id IN (910,912) AND vendedor_id=901 AND cliente_id=?',[id])).n,2);
  await progress('processed',2);
  assert.equal((await one('SELECT COUNT(*) n FROM carrito_invitado_acuses WHERE pedido_id=?',[p])).n,1);
  // Prueba del otro caso admitido por el ERP. Un mismo definitivo agrupa las dos líneas.
  const completo=await nuevo([{sku:'TEST0003',cantidad:100},{sku:'TEST0004',cantidad:10}]);
  await run(validar,completo.vote(sales));await run(validar,completo.vote(admin));
  await sql(enable,[completo.cliente_id]);
  await transaction(pool,async cx=>{
    await cx.execute(definitive,[915,completo.cliente_id,901]);
    const [r]=await cx.execute('UPDATE pedido_preliminar_detalle SET pedido_id=915 WHERE pedido_preliminar_id=?',[completo.orderId]);
    assert.equal(r.affectedRows,2);
  });
  const conjunto=await completo.status();
  assert.deepEqual([conjunto.stage,conjunto.convertedLines,conjunto.totalLines],['processed',2,2]);
  assert.equal((await one('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=?',[completo.orderId])).definitivo_id,915);
  console.log('PASS · Documento único y destinos múltiples. Una conciliación individual no acredita el conjunto. Vínculo inconsistente en revisión.');
  console.log('PASS · Dos definitivos para un preliminar. Se bloquea la línea sin stock y se admite tras reponerla, aun agotado el primer artículo. Pase de cartera sin reatribución.');

  for(const [decision,expected] of [['observar','observada'],['rechazar','rechazada'],['revocar','revocada']]){
    const next=await nuevo();
    await run(validar,next.vote(admin));
    if(decision==='revocar'){
      await run(validar,next.vote(sales));
      await sql(enable,[next.cliente_id]);
    }
    const result=await run(validar,next.vote(admin,decision));
    assert.equal(result.estado,expected);
    assert.equal((await one('SELECT habilitado FROM clientes WHERE id=?',[next.cliente_id])).habilitado,0);
    await blocked(enable,[next.cliente_id]);
    await assert.rejects(run(validar,next.vote(sales)));
  }
  console.log('PASS · 1.5.9 con dos roles simulados, decisiones y reintentos. Sin disparadores en pedidos ni remitos.');
};
