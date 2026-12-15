'use strict';
// 1.5.6 · Sólo datos sintéticos del servidor efímero creado por mysql/aislado.py.
// Primero se constata el rechazo del esquema estricto. La variante permisiva
// simula capacidad de laboratorio y nunca modifica una réplica del negocio.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {sembrar}=require('../mysql/lista.cjs');
const {registrar}=require('./dictamen.cjs');
const {registrarPrimera}=require('./arm.cjs');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  const sql=async(q,args=[]) => (await pool.execute(q,args))[0];
  const [instance]=await sql('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(instance.base,/^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(instance.offline),1);
  const {reviewGuest,confirmGuest,requireArmFirst}=load('@/lib/guestOrder');
  const rules={first:20000,repeat:0,key:randomBytes(32)};
  const who={series:ref(),subject:ref()};
  const request=(cantidad=100)=>({cartId:ref(),items:[{sku:'TEST0003',cantidad}]});
  const review=(body,arm=who)=>reviewGuest(pool,37,body,rules,arm);
  const ready=async(body=request())=>{
    const result=await review(body);
    assert.equal(result.minimumCents,20000);
    for(const key of ['series','subject','referencia','auth_id','binding'])assert(!Object.hasOwn(result,key));
    return {...body,expires:result.expires,proof:result.proof};
  };
  const guard=async()=>{};
  const confirm=(body,arm=who)=>confirmGuest(37,body,rules,guard,arm);
  const approval=revision=>({cliente_id:37,serie:who.series,titular:who.subject,revision,
    referencia:ref(),auth_id:1,alta_verificada:1,condiciones_verificadas:1,
    primera_verificada:1,comprobada:Date.now()-500,vence:Date.now()+3600000});
  const account={code:'ACCOUNT'},contract={code:'CHECK'};
  const empty=async()=>{
    for(const table of ['pedido_preliminar','pedido_preliminar_detalle','carrito_invitado_acuses']){
      assert.equal((await sql('SELECT COUNT(*) n FROM '+table))[0].n,0);
    }
  };
  await sembrar(pool);
  const cx=await pool.getConnection();
  try{
    await assert.rejects(requireArmFirst(pool,37,who),account);
    process.env.GUEST_ARM_V156='1';
    await assert.rejects(requireArmFirst(pool,37,who),account);
    process.env.GUEST_ARM_WITHOUT_SELLER_V156='1';
    await assert.rejects(requireArmFirst(pool,37,who),contract);
    await cx.query('ALTER TABLE clientes MODIFY vendedor_id INT NULL');
    assert.equal(await registrarPrimera(cx,approval(2)),'retenida');
    await sql('UPDATE clientes SET vendedor_id=NULL WHERE id=37');
    assert.equal(await registrarPrimera(cx,approval(3)),'verificada');
    await assert.rejects(review(request()),contract);
    await empty();
    console.log('PASS · Sin opciones explícitas o con vendedor obligatorio se conserva el intento. Cero pedidos.');
    await cx.query('ALTER TABLE pedido_preliminar MODIFY vendedor_id INT NULL');
    await cx.query('ALTER TABLE pedidos ADD vendedor_id INT NOT NULL');
    await assert.rejects(review(request()),contract);
    await cx.query('ALTER TABLE pedidos MODIFY vendedor_id INT NULL');
    await assert.rejects(reviewGuest(pool,37,request(),rules),account);
    await assert.rejects(reviewGuest(pool,37,request(),{...rules,first:1},who),contract);
    await assert.rejects(review({...request(),series:who.series}),{code:'INVALID'});
    await assert.rejects(review(request(),{...who,series:ref()}),account);
    await assert.rejects(review(request(),{...who,subject:ref()}),account);
    await assert.rejects(confirm(await ready(request(99))),{code:'MINIMUM'});
    const first=await ready();
    await assert.rejects(confirmGuest(37,first,rules,undefined,who),contract);
    assert.equal(await registrarPrimera(cx,{...approval(4),primera_verificada:0}),'retenida');
    await assert.rejects(confirm(first),account);
    await assert.rejects(registrarPrimera(cx,approval(3)),/posterior/);
    assert.equal(await registrarPrimera(cx,approval(5)),'verificada');
    await assert.rejects(confirm(first),{code:'CHANGED'});
    assert.equal(await registrar(cx,{cliente_id:37,revision:6,revocar:true}),'revocada');
    await assert.rejects(review(request()),account);
    assert.equal(await registrarPrimera(cx,approval(7)),'verificada');
    const expired=await ready();
    await sql('UPDATE carrito_invitado_arm_dictamen SET comprobada=?,vence=? WHERE cliente_id=37',[Date.now()-13000,Date.now()-10000]);
    await assert.rejects(confirm(expired),account);
    assert.equal(await registrarPrimera(cx,approval(8)),'verificada');
    const ticket=await ready();
    await sql('UPDATE clientes SET vendedor_id=0 WHERE id=37');
    await assert.rejects(confirm(ticket),account);
    await sql('UPDATE clientes SET vendedor_id=1 WHERE id=37');
    await assert.rejects(confirm(ticket),account);
    await sql('UPDATE clientes SET vendedor_id=NULL WHERE id=37');
    await sql('INSERT INTO clientes_auth(id,cliente_id) VALUES(70,37)');
    await assert.rejects(confirm(ticket),account);
    await sql('DELETE FROM clientes_auth WHERE id=70');
    await sql('INSERT INTO pedidos (id,cliente_id,remito_id) VALUES (802,37,NULL)');
    await assert.rejects(confirm(ticket),account);
    await sql('DELETE FROM pedidos WHERE id=802');
    await sql("INSERT INTO remitos VALUES (702,NULL,37,'normal','entregado')");
    await assert.rejects(confirm(ticket),account);
    await sql('DELETE FROM remitos WHERE id=702');
    await empty();
    console.log('PASS · Serie, titular, decisión vigente, vendedor NULL, identidad única, primera compra y mínimo de USD 200 comprobados.');
    const rollback={...who,afterOrder:async(conn,id)=>{
      const [[row]]=await conn.execute('SELECT pedido_id FROM carrito_invitado_acuses WHERE cliente_id=37');
      assert.equal(row.pedido_id,id);
      throw Error('Oportunidad no disponible');
    }};
    await assert.rejects(confirm(ticket,rollback),/Oportunidad no disponible/);
    await empty();
    console.log('PASS · Un fallo de actualización de la oportunidad revierte pedido, detalle y acuse juntos.');
    const second=await ready();
    let updates=0;
    const context={...who,afterOrder:async()=>{updates++}};
    const [x,y]=await Promise.all([confirm(ticket,context),confirm(ticket,context)]);
    assert.equal(updates,1);assert.equal(x.orderId,y.orderId);assert.notEqual(x.repeated,y.repeated);
    await assert.rejects(confirm(second),account);
    assert.equal((await confirm(ticket,context)).orderId,x.orderId);
    for(const table of ['pedido_preliminar','pedido_preliminar_detalle','carrito_invitado_acuses']){
      assert.equal((await sql('SELECT COUNT(*) n FROM '+table))[0].n,1);
    }
    const [row]=await sql('SELECT cliente_id,vendedor_id FROM pedido_preliminar WHERE id=?',[x.orderId]);
    assert.equal(row.cliente_id,37);assert.equal(row.vendedor_id,null);
    assert.equal(updates,1);
    assert.equal(await registrarPrimera(cx,approval(9)),'retenida');
    console.log('PASS · Dos confirmaciones simultáneas, una nueva intención bloqueada, un reintento. Un único pedido preliminar y acuse sin vendedor.');
  }finally{
    cx.release();
    delete process.env.GUEST_ARM_V156;
    delete process.env.GUEST_ARM_WITHOUT_SELLER_V156;
  }
};
