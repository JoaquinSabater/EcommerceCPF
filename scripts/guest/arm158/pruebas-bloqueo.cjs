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
  const admin={usuario_id:10,rol:'administracion'},sales={usuario_id:20,rol:'ventas'};
  await sql("INSERT INTO arm_validadores(usuario_id,rol,activo) VALUES (10,'administracion',1),(20,'ventas',1),(30,'ventas',0)");
  let seq=0;
  async function nuevo(){
    ++seq;
    const base='30'+String(seq).padStart(8,'0');
    const suma=[5,4,3,2,7,6,5,4,3,2].reduce((t,p,i)=>t+p*Number(base[i]),0);
    const dv=(11-suma%11)%11;
    if(dv===10)return nuevo();
    const profile={business:'Comercio de ensayo',cuit:base+dv,contact:'Contacto de prueba',
      phone:String(1100000040+seq),email:'ensayo'+seq+'@example.invalid',address:'Calle de prueba 123',
      city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000'};
    const visitor={attempt:ref(),subject:ref(),items:[{sku:'TEST0003',cantidad:100}]};
    const exec=body=>transaction(pool,cx=>pendingCheckout(cx,key,visitor,{profile,...body}));
    const {proof,expires}=await exec({action:'guestReview'});
    const {orderId}=await exec({action:'guestConfirm',proof,expires,accepted:true});
    const {cliente_id,revision,estado}=await one('SELECT * FROM arm_pendientes WHERE pedido_id=?',[orderId]);
    assert.equal(estado,'pendiente');
    const doc={pedido_id:orderId,huella:proof,revision};
    const vote=(actor,decision='aprobar')=>({...doc,...actor,decision,referencia:ref(),vence:decision==='aprobar'?Date.now()+120000:null});
    return {doc,cliente_id,orderId,vote};
  }
  const {doc,cliente_id:id,orderId:p,vote}=await nuevo();
  const enable='UPDATE clientes SET habilitado=1 WHERE id=?';
  const definitive='INSERT INTO pedidos(id,cliente_id,vendedor_id,pedido_preliminar_id) VALUES(?,?,?,?)';
  const confirm=[910,id,901,p];
  const remito='INSERT INTO remitos(id,pedido_id,cliente_id) VALUES(911,?,?)';
  assert.equal((await run(listar,admin)).length,1);
  for(const actor of [admin,sales]){
    const result=await run(ver,{...doc,...actor});
    assert(result.ficha&&result.lineas.length===1&&Number(result.lineas[0].cantidad)===100);
  }
  await assert.rejects(run(ver,{...doc,...admin,rol:'ventas'}));
  await assert.rejects(run(ver,{...doc,...sales,usuario_id:30}));
  await assert.rejects(run(listar,{...sales,usuario_id:30}));
  await assert.rejects(run(validar,{...vote(admin),revision:2}));
  await assert.rejects(run(validar,{...vote(sales),huella:ref()+ref()}));
  await assert.rejects(run(validar,{...vote(admin),vence:Date.now()-1}));
  await assert.rejects(run(validar,vote(sales,'revocar')));
  await blocked(enable,[id]);
  await blocked(definitive,confirm);
  await blocked(remito,[801,id]);
  await blocked('UPDATE clientes SET cuit_dni=NULL WHERE id=?',[id]);
  await blocked('UPDATE clientes SET vendedor_id=1 WHERE id=?',[id]);
  await blocked('UPDATE arm_solicitudes SET revision=revision+1 WHERE pedido_id=?',[p]);
  await blocked('DELETE FROM arm_solicitudes WHERE pedido_id=?',[p]);
  await blocked('UPDATE pedido_preliminar SET cliente_id=38 WHERE id=?',[p]);
  await blocked('UPDATE pedido_preliminar SET vendedor_id=1 WHERE id=?',[p]);
  await blocked('DELETE FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=?',[p]);
  await blocked('UPDATE pedido_preliminar_detalle SET cantidad_solicitada=1 WHERE pedido_preliminar_id=?',[p]);
  await blocked("INSERT INTO pedido_preliminar_detalle(pedido_preliminar_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario) VALUES(?,'TEST0003',1,2)",[p]);
  await blocked('UPDATE pedidos SET cliente_id=? WHERE id=801',[id]);
  await blocked('UPDATE remitos SET cliente_id=? WHERE id=701',[id]);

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
  assert.equal((await run(validar,vote(sales))).estado,'aprobado');
  await blocked(definitive,confirm);
  await sql('UPDATE arm_validadores SET activo=0 WHERE usuario_id=20');
  await blocked(enable,[id]);
  await sql('UPDATE arm_validadores SET activo=1 WHERE usuario_id=20');
  await sql("UPDATE articulos SET precio_venta=2.01 WHERE codigo_interno='TEST0003'");
  await blocked(enable,[id]);
  await sql("UPDATE articulos SET precio_venta=2 WHERE codigo_interno='TEST0003'");
  await sql(enable,[id]);
  await blocked(definitive,[910,id,1,p]);
  await blocked(definitive,[910,id,901,null]);
  await blocked(definitive,[910,38,901,p]);
  await sql("UPDATE ensayo_stock SET fisico=10 WHERE sku='TEST0003'");
  await blocked(definitive,confirm);
  await sql("UPDATE ensayo_stock SET fisico=502 WHERE sku='TEST0003'");
  await sql(definitive,confirm);
  assert.equal((await one('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=? AND cliente_id=?',[p,id])).definitivo_id,910);
  await assert.rejects(sql(definitive,[912,id,901,p]),{code:'ER_DUP_ENTRY'});
  await assert.rejects(run(validar,vote(admin,'revocar')));
  await blocked(remito,[910,38]);
  await sql(remito,[910,id]);
  await sql('UPDATE pedidos SET remito_id=911 WHERE id=910');
  await blocked('UPDATE pedidos SET vendedor_id=1 WHERE id=910');
  // La transferencia comercial posterior no debe mover el primer pedido.
  await sql('UPDATE clientes SET vendedor_id=2 WHERE id=?',[id]);
  await sql(definitive,[913,id,2,null]);
  await sql(definitive,[914,38,1,null]);
  assert.equal((await one('SELECT vendedor_id FROM pedidos WHERE id=910')).vendedor_id,901);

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
  console.log('1.5.8 · Barrera verificada con dos roles simulados, decisiones, reintentos, disponibilidad y pase sin reasignar el origen.');
};
