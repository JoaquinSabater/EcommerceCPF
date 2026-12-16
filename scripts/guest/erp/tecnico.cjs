'use strict';
// Sólo en la base efímera que crea mysql/aislado.py. Los identificadores son ficticios.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {sembrar,decision}=require('../mysql/lista.cjs');
const {registrarPrimera}=require('./arm.cjs');
const {registrar}=require('./dictamen.cjs');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  const sql=async(q,args=[]) => (await pool.execute(q,args))[0];
  const [instance]=await sql('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(instance.base,/^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(instance.offline),1);
  const {reviewGuest,confirmGuest}=load('@/lib/guestOrder');
  const rules={first:20000,repeat:0,key:randomBytes(32)};
  const who={series:ref(),subject:ref()};
  const request=()=>({cartId:ref(),items:[{sku:'TEST0003',cantidad:100}]});
  const guard=async()=>{};
  let updates=0;
  const context={...who,afterOrder:async(conn,id)=>{
    const [[row]]=await conn.execute('SELECT vendedor_id FROM pedido_preliminar WHERE id=?',[id]);
    assert.equal(row.vendedor_id,77);
    updates++;
  }};
  const review=(body=request())=>reviewGuest(pool,37,body,rules,who);
  const confirm=(body,arm=context)=>confirmGuest(37,body,rules,guard,arm);
  await sembrar(pool);
  const cx=await pool.getConnection();
  try{
    const names=['GUEST_ARM_V156','GUEST_ARM_WITHOUT_SELLER_V156','GUEST_ARM_TECHNICAL_V157','GUEST_ARM_SELLER_ID_V157'];
    assert(names.every(k=>process.env[k]===undefined));
    process.env.GUEST_ARM_V156='1';
    process.env.GUEST_ARM_TECHNICAL_V157='1';
    process.env.GUEST_ARM_SELLER_ID_V157='77';
    const grant=(revision,vendedor_id=77)=>registrarPrimera(cx,{
      cliente_id:37,serie:who.series,titular:who.subject,revision,vendedor_id,referencia:ref(),
      auth_id:1,alta_verificada:1,condiciones_verificadas:1,primera_verificada:1,
      comprobada:Date.now()-1000,vence:Date.now()+3600000});
    await pool.query('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
    await sql("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES (77,'ARM – Captación Digital',1)");
    await sql('UPDATE clientes SET vendedor_id=77 WHERE id=37');
    assert.equal(await grant(2),'retenida');
    await sql('INSERT INTO carrito_invitado_tecnico (id,vendedor_id,activo) VALUES (1,77,0)');
    assert.equal(await grant(3),'retenida');
    assert.equal(await registrar(cx,{...decision(37,4),vendedor_id:77}),'retenida');
    await sql('UPDATE carrito_invitado_tecnico SET activo=1 WHERE id=1');
    assert.equal(await registrar(cx,{...decision(37,5),vendedor_id:77}),'retenida');
    assert.equal(await grant(6,1),'retenida');
    assert.equal(await grant(7,null),'retenida');
    process.env.GUEST_ARM_WITHOUT_SELLER_V156='1';
    assert.equal(await grant(8),'retenida');
    delete process.env.GUEST_ARM_WITHOUT_SELLER_V156;
    await sql("UPDATE vendedores SET nombre='ARM – Captacion Digital' WHERE id=77");
    assert.equal(await grant(9),'retenida');
    await sql("UPDATE vendedores SET nombre='ARM – Captación Digital' WHERE id=77");
    assert.equal(await grant(10),'verificada');
    await assert.rejects(reviewGuest(pool,37,request(),rules),{code:'ACCOUNT'});
    console.log('PASS · ID reservado fuera del canal humano incluso desactivado. Dictamen técnico sólo con coincidencia exacta.');
    const body=request();
    const {minimumCents,totalCents,expires,proof}=await review(body);
    assert.equal(minimumCents,20000);assert.equal(totalCents,20000);
    const ticket={...body,expires,proof};
    await assert.rejects(confirm(ticket,who),{code:'CHECK'});
    for(const bad of ['1','0','077','77.0','77 ','9007199254740992']){
      process.env.GUEST_ARM_SELLER_ID_V157=bad;
      await assert.rejects(confirm(ticket),{code:'ACCOUNT'});
    }
    process.env.GUEST_ARM_SELLER_ID_V157='77';
    await sql("UPDATE vendedores SET nombre='ARM – Captacion Digital' WHERE id=77");
    await assert.rejects(confirm(ticket),{code:'ACCOUNT'});
    await sql("UPDATE vendedores SET nombre='ARM – Captación Digital' WHERE id=77");
    await sql('UPDATE carrito_invitado_tecnico SET activo=0 WHERE id=1');
    await assert.rejects(confirm(ticket),{code:'ACCOUNT'});
    await sql('UPDATE carrito_invitado_tecnico SET activo=1 WHERE id=1');
    await sql('UPDATE clientes SET vendedor_id=1 WHERE id=37');
    await assert.rejects(confirm(ticket),{code:'ACCOUNT'});
    await sql('UPDATE clientes SET vendedor_id=77 WHERE id=37');
    await assert.rejects(confirm(ticket,{...who,afterOrder:async()=>{throw Error('Fallo de registro')}}),/Fallo de registro/);
    for(const table of ['pedido_preliminar','pedido_preliminar_detalle','carrito_invitado_acuses']){
      assert.equal((await sql('SELECT COUNT(*) n FROM '+table))[0].n,0);
    }
    console.log('PASS · Sin registro, configuración válida o vendedor coincidente, el cierre no deja pedidos ni acuses.');
    const [x,y]=await Promise.all([confirm(ticket),confirm(ticket)]);
    assert.equal(x.orderId,y.orderId);assert.notEqual(x.repeated,y.repeated);assert.equal(updates,1);
    assert.deepEqual(await sql('SELECT vendedor_id FROM pedido_preliminar WHERE cliente_id=37'),[{vendedor_id:77}]);
    assert.deepEqual(await sql('SELECT vendedor_id FROM clientes WHERE id=37'),[{vendedor_id:77}]);
    assert.deepEqual(await sql('SELECT excluir_informes FROM vendedores WHERE id=77'),[{excluir_informes:1}]);
    await assert.rejects(review(),{code:'ACCOUNT'});
    console.log('PASS · Dos confirmaciones simultáneas generaron un preliminar y un registro técnico. ARM conserva vendedor e indicador en 1.');
  }finally{
    cx.release();
    for(const k of ['GUEST_ARM_V156','GUEST_ARM_WITHOUT_SELLER_V156','GUEST_ARM_TECHNICAL_V157','GUEST_ARM_SELLER_ID_V157'])delete process.env[k];
  }
};
