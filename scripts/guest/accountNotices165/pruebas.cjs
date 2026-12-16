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
  const before=await send(await ready());
  assert.equal(before.repeated,false);
  process.env.GUEST_ACCOUNT_V165='1';
  const first=await ready();
  await assert.rejects(send(first),{code:'ER_NO_SUCH_TABLE'});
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
  const seen=[];
  const accept=async m=>{seen.push(m);return 'accepted'};
  const fire=(n,adapter=accept)=>dispatchAccountNotice(pool,n.id,adapter);
  process.env.GUEST_ACCOUNT_V165='0';
  assert.equal(await fire(notices[0]),false);
  assert.equal(seen.length,0);
  process.env.GUEST_ACCOUNT_V165='1';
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
};
