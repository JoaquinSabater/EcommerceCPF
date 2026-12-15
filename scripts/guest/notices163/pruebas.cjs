'use strict';
// Prueba independiente de navegador y servicios de correo. Sólo el socket temporal.
const assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const {ficha}=require('../erp/lista.test.cjs'),{publicar}=require('../erp/lista.cjs');
const {stockAntes}=require('../arm158/verificar-ficha.cjs');
const {probarParciales,probarCompleto}=require('../arm158/simular-erp.cjs');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {dispatchNotice,enqueueNotice}=require('../../../src/lib/guestNotices.ts');
const ref=()=>randomBytes(16).toString('hex');
module.exports=async(pool,load)=>{
  await laboratorio(pool);
  process.env.GUEST_NOTICES_V163='1';
  await require('../arm158/sembrar.cjs')(pool);
  const {pendingCheckout}=load('@/lib/guestPending'),{transaction}=load('@/lib/waDraft');
  const products=finalItems.map(({sku,unitCents})=>({sku,unit_cents:unitCents,step:1}));
  await pool.query('INSERT INTO articulos (codigo_interno,modelo,item_id,precio_venta,ubicacion,es_pesificado,stock_actual,code) VALUES ?',
    [products.map(({sku,unit_cents})=>[sku,sku,3,unit_cents/100,'SALA',0,100,sku])]);
  await pool.query('INSERT INTO ensayo_stock VALUES ?',[products.map(({sku})=>[sku,100,2])]);
  await pool.query('INSERT INTO ensayo_admisibles VALUES ?',[products.map(({sku})=>[sku])]);
  const cx=await pool.getConnection();
  try{
    const result=await publicar(cx,ficha(products,{version:'12.0'}),'lista-sintetica');
    assert.equal(result.estado,'activa');
  }finally{cx.release()}
  const query=async(q,args=[])=>(await pool.execute(q,args))[0];
  const key=ref(),items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
  const count=async()=>Number((await query('SELECT COUNT(*) n FROM arm_avisos'))[0].n);
  async function create(i){
    const profile={business:'Comercio de ensayo',cuit:['30000000015','30000000031','30000003308','30000003316'][i],
      contact:'Contacto de ensayo',phone:String(1100000670+i),email:'prueba'+i+'@example.invalid',
      address:'Calle de prueba 123',city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000',
      nombre:'Nombre de ensayo',apellido:'Apellido de ensayo',provincia_id:101,localidad_id:501,condicion_iva_id:71};
    const visitor={items,attempt:ref(),subject:ref()};
    const run=body=>transaction(pool,conn=>pendingCheckout(conn,key,visitor,body));
    const {proof,expires,totalCents}=await run({action:'guestReview',profile});
    assert.equal(totalCents,20500);
    const confirm={action:'guestConfirm',proof,expires,profile,accepted:true};
    const before=await count();
    await assert.rejects(transaction(pool,async conn=>{
      await pendingCheckout(conn,key,visitor,confirm);
      throw Error('Revertir acuse');
    }),/Revertir acuse/);
    assert.equal(await count(),before);
    const [a,b]=await Promise.all([run(confirm),run(confirm)]);
    assert.equal(a.orderId,b.orderId);
    assert.equal(await count(),before+1);
    return a.orderId;
  }
  const partial=await create(0);
  await probarParciales(pool,partial,'web',async()=>{},await stockAntes(pool));
  const full=await create(1);
  await probarCompleto(pool,full,'web',async()=>{},await stockAntes(pool));
  console.log('PASS · Avisos incluso sin navegador. Interrupción del alta revierte el acuse y la cola. Reintento concurrente único.');

  const docs=await query('SELECT definitivo_id,cliente_id FROM arm_pedidos_definitivos WHERE pedido_id=?',[partial]);
  assert.equal(docs.length,2);
  const ship=async conn=>enqueueNotice(conn,partial,'shipment');
  assert.equal(await transaction(pool,ship),false);
  for(const [i,doc] of docs.entries()){
    await transaction(pool,async conn=>{
      await conn.execute("INSERT INTO remitos(id,pedido_id,cliente_id,estado) VALUES(?,?,?,'despachado')",
        [6701+i,doc.definitivo_id,doc.cliente_id]);
      await conn.execute('UPDATE pedidos SET remito_id=? WHERE id=?',[6701+i,doc.definitivo_id]);
      assert.equal(await ship(conn),i===1);
    });
  }
  await transaction(pool,ship);
  const shipped=await query("SELECT id FROM arm_avisos WHERE tipo='shipped'");
  assert.equal(shipped.length,1);
  const adapter={allowed:async()=>true,issueAccess:async()=>{throw Error('Activación repetida')},
    send:async msg=>msg.kind==='shipped'?'accepted':'unknown'};
  assert.equal(await dispatchNotice(pool,shipped[0].id,adapter),true);
  console.log('PASS · Despacho sólo con constancia en ambos destinos del mismo titular y un solo aviso.');

  const blocked=await create(2),uncertain=await create(3);
  const notice=async order=>(await query('SELECT id FROM arm_avisos WHERE pedido_id=?',[order]))[0].id;
  let calls=0;
  const transport={...adapter,send:async()=>{calls++;throw Error('Resultado desconocido')}};
  assert.equal(await dispatchNotice(pool,await notice(blocked),{...transport,allowed:async()=>false}),false);
  assert.equal(calls,0);
  for(let i=0;i<2;i++)assert.equal(await dispatchNotice(pool,await notice(uncertain),transport),false);
  assert.equal(calls,1);
  const status=async order=>(await query('SELECT estado,motivo FROM arm_avisos WHERE pedido_id=?',[order]))[0];
  assert.deepEqual(await status(blocked),{estado:'skipped',motivo:'channel'});
  assert.deepEqual(await status(uncertain),{estado:'review',motivo:'uncertain'});
  console.log('PASS · Canal sin autorización omitido. Ante resultado incierto, revisión sin nuevos envíos.');
  await require('../access163/pruebas.cjs')(pool,load,{full,partial,blocked});
};
