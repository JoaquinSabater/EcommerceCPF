'use strict';
// Datos de ensayo, MySQL temporal sin TCP. La entrega se registra en memoria.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
module.exports=async(pool,load)=>{
  const {reviewGuest,confirmGuest}=load('@/lib/guestOrder');
  const {dispatchAccountNotice}=load('@/lib/guestAccountNotices');
  const rules={key:randomBytes(32),first:20000,repeat:0};
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const ready=async()=>{
    const selection={cartId:randomBytes(16).toString('hex'),items:[{sku:'TEST0001',cantidad:2}]};
    const {proof,expires}=await reviewGuest(pool,38,selection,rules);
    return {...selection,proof,expires};
  };
  const send=(body,id=38)=>confirmGuest(id,body,rules);
  await require('../mysql/lista.cjs')(pool);
  const legacy=await ready();
  const before=await send(legacy);
  assert.equal(before.repeated,false);
  await pool.query(fs.readFileSync(path.join(__dirname,'../recompra166/acuses.sql'),'utf8'));
  Object.assign(process.env,{GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1'});
  const selection=({cartId,items})=>({cartId,items});
  await assert.rejects(reviewGuest(pool,38,selection(legacy),rules),{code:'USED'});
  await assert.rejects(send(legacy),{code:'USED'});
  const first=await ready();
  await assert.rejects(send(first),{code:'ER_NO_SUCH_TABLE'});
  assert.equal((await sql('SELECT COUNT(*) n FROM carrito_recompra_acuses'))[0].n,0);
  for(const table of ['carrito_invitado_acuses','pedido_preliminar','pedido_preliminar_detalle']){
    assert.equal((await sql('SELECT COUNT(*) n FROM '+table))[0].n,1);
  }
  console.log('PASS · Opción apagada sin tabla. Con la opción activa, fallo de cola revierte cabecera, detalle y acuse.');
  await pool.query(fs.readFileSync(path.join(__dirname,'avisos.sql'),'utf8'));
  const rows=async order=>sql('SELECT * FROM carrito_cuenta_avisos WHERE pedido_id=? ORDER BY destinatario',[order]);
  assert.equal((await rows(before.orderId)).length,0);
  await assert.rejects(send({...first,vendedor_id:2}),{code:'INVALID'});
  await assert.rejects(send(first,37),{code:'CHANGED'});
  assert.equal((await sql('SELECT id FROM carrito_cuenta_avisos')).length,0);
  const responses=await Promise.all(Array.from({length:5},()=>send(first)));
  const order=responses[0].orderId;
  assert(responses.every(r=>r.orderId===order));
  assert.equal(responses.filter(r=>!r.repeated).length,1);
  assert.equal((await send(first)).repeated,true);
  const notices=await rows(order);
  assert.deepEqual(notices.map(r=>[r.destinatario,r.cliente_id,r.vendedor_id,r.estado]),
    [['cliente',38,1,'pending'],['vendedor',38,1,'pending']]);
  assert.notEqual(notices[0].entrega,notices[1].entrega);
  Object.assign(process.env,{GUEST_ACCOUNT_V165:'0',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'0'});
  await assert.rejects(reviewGuest(pool,38,selection(first),rules),{code:'USED'});
  await assert.rejects(send(first),{code:'USED'});
  Object.assign(process.env,{GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1'});
  assert.deepEqual(await reviewGuest(pool,38,selection(first),rules),{recovered:true,orderId:order});
  assert.equal((await sql('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n,2);
  console.log('PASS · Al alternar las opciones, una referencia de otra versión no crea un segundo pedido.');
  const seen=[];
  const accept=async m=>{seen.push(m);return 'accepted'};
  const fire=(n,adapter=accept)=>dispatchAccountNotice(pool,n.id,adapter);
  process.env.GUEST_ACCOUNT_V165='0';
  assert.equal(await fire(notices[0]),false);
  assert.equal(seen.length,0);
  process.env.GUEST_ACCOUNT_V165='1';
  process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165='0';
  assert.equal(await fire(notices[0]),false);
  process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165='1';
  await Promise.all(notices.flatMap(n=>[fire(n),fire(n)]));
  assert.deepEqual(seen.map(r=>[r.role,r.recipientId]).sort(),[['cliente',38],['vendedor',1]]);
  assert(seen.every(m=>m.order===order&&m.deliveryId===notices.find(n=>n.destinatario===m.role).entrega&&
    m.text.includes('preliminar')&&!m.text.includes('@')));
  assert((await rows(order)).every(n=>n.estado==='sent'));
  console.log('PASS · Cinco cierres simultáneos y reintento. Un pedido, un aviso al titular y otro al vendedor, simulados una vez cada uno.');
  const second=(await send(await ready())).orderId;
  const [client,seller]=await rows(second);
  let calls=0;
  const fail=async()=>{calls++;throw Error('Incierto')};
  assert.equal(await fire(client,fail),false);
  assert.equal(await fire(client,fail),false);
  assert.equal(calls,1);
  assert.equal(await fire(seller,async()=>'no_channel'),false);
  assert.deepEqual((await rows(second)).map(r=>[r.estado,r.motivo]),[['review','incierto'],['skipped','canal']]);
  const third=(await send(await ready())).orderId;
  await sql('UPDATE clientes SET vendedor_id=2 WHERE id=38');
  for(const n of await rows(third))assert.equal(await fire(n),false);
  assert((await rows(third)).every(n=>n.estado==='review'&&n.motivo==='identidad'));
  assert.equal(seen.length,2);
  console.log('PASS · Entrega incierta sin reintento, canal sin permiso omitido y cambio de vendedor retenido antes del envío.');

  // Reconstruir la cuenta de prueba como cartera técnica con entrega y pago conciliado.
  await pool.query('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
  await sql("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES (77,'ARM – Captación Digital',1)");
  await sql('INSERT INTO carrito_invitado_tecnico (id,vendedor_id,activo) VALUES (1,77,1)');
  await sql('UPDATE clientes SET vendedor_id=77 WHERE id=38');
  await sql('UPDATE pedidos SET vendedor_id=77 WHERE id=801 AND cliente_id=38');
  Object.assign(process.env,{GUEST_ARM_V156:'1',GUEST_ARM_TECHNICAL_V157:'1',GUEST_ARM_SELLER_ID_V157:'77'});
  const cx=await pool.getConnection();
  try{
    const {decision}=require('../mysql/lista.cjs');
    const {registrar}=require('../erp/dictamen.cjs');
    assert.equal(await registrar(cx,{...decision(38,2),vendedor_id:77}),'verificada');
  }finally{cx.release()}
  const arm=await ready();
  const closes=await Promise.all(Array.from({length:5},()=>send(arm)));
  const armOrder=closes[0].orderId;
  assert(closes.every(r=>r.orderId===armOrder));
  assert.equal(closes.filter(r=>!r.repeated).length,1);
  const recovered=await send(arm);
  assert.equal(recovered.repeated,true);
  assert.equal(recovered.orderId,armOrder);
  assert.equal((await sql('SELECT COUNT(*) n FROM carrito_recompra_acuses WHERE pedido_id=? AND tecnico=1 AND vendedor_id=77',[armOrder]))[0].n,1);
  const pending=await rows(armOrder);
  assert.deepEqual(pending.map(r=>[r.destinatario,r.cliente_id,r.vendedor_id,r.estado]),
    [['cliente',38,77,'pending'],['ventas',38,77,'pending']]);
  await assert.rejects(sql(`INSERT INTO carrito_cuenta_avisos (pedido_id,cliente_id,vendedor_id,auth_id,destinatario,entrega)
    SELECT pedido_id,cliente_id,vendedor_id,auth_id,'vendedor',UUID() FROM carrito_cuenta_avisos
    WHERE pedido_id=? AND destinatario='ventas'`,[armOrder]),{code:'ER_DUP_ENTRY'});
  seen.length=0;
  await Promise.all(pending.flatMap(n=>[fire(n),fire(n)]));
  assert.deepEqual(seen.map(r=>[r.role,r.recipientId]).sort(),[['cliente',38],['ventas',null]]);
  assert(seen.every(m=>m.order===armOrder&&m.deliveryId===pending.find(n=>n.destinatario===m.role).entrega));
  assert((await rows(armOrder)).every(n=>n.estado==='sent'));
  assert.equal((await send(arm)).orderId,armOrder);
  assert.deepEqual((await rows(armOrder)).map(n=>n.entrega),pending.map(n=>n.entrega));
  console.log('PASS · Recompra ARM concurrente y recuperada. Un aviso al cliente y uno a Ventas sin asignación comercial.');

  const other=(await send(await ready())).orderId;
  assert.notEqual(other,armOrder);
  await sql('UPDATE vendedores SET excluir_informes=0 WHERE id=77');
  seen.length=0;
  for(const n of await rows(other))assert.equal(await fire(n),true);
  assert.deepEqual(seen.map(r=>[r.role,r.recipientId]).sort(),[['cliente',38],['ventas',null]]);
  assert((await rows(other)).every(n=>n.estado==='sent'));
  const inactive=(await send(await ready())).orderId;
  await sql('UPDATE carrito_invitado_tecnico SET activo=0 WHERE id=1');
  for(const n of await rows(inactive))assert.equal(await fire(n),false);
  assert.deepEqual((await rows(inactive)).map(n=>[n.estado,n.motivo]),[['review','identidad'],['review','identidad']]);
  assert.equal(seen.length,2);
  assert.deepEqual(await sql('SELECT excluir_informes FROM vendedores WHERE id=77'),[{excluir_informes:0}]);
  assert.equal((await sql('SELECT COUNT(*) n FROM carrito_invitado_acuses'))[0].n,1);
  console.log('PASS · Con informes visibles se despacha el par. Con reserva inactiva se retienen los dos avisos. Las recompras no modifican acuses de alta.');
};
