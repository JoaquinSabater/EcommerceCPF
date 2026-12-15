'use strict';
// Solo se ejecuta desde mysql/aislado.py con el banco efímero, sin red.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {randomBytes}=require('node:crypto');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  const {requireGuestLab}=load('@/lib/guestCatalog');
  const {transaction}=load('@/lib/waDraft');
  const {captureOpportunity,requestOpportunity,opportunityStatus,bindOpportunity,
    requireOpportunity,orderOpportunity}=load('@/lib/armOpportunity');
  await requireGuestLab(pool);
  const sql=async(q,params=[])=> (await pool.execute(q,params))[0];
  for(const q of fs.readFileSync(path.join(__dirname,'oportunidad.sql'),'utf8')
    .replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
    assert(/^CREATE (?:TABLE|SQL SECURITY INVOKER VIEW) arm_/.test(q));
    await pool.query(q);
  }
  const series=ref(),subject=ref(),capture={prospectId:501,commerce:ref(),origin:'campana',originRef:ref()};
  const tx=fn=>transaction(pool,fn);
  const create=(changes={},s=series,t=subject)=>tx(cx=>captureOpportunity(cx,s,t,{...capture,...changes}));
  const status=()=>tx(cx=>opportunityStatus(cx,series,subject));
  const signup=()=>tx(cx=>requestOpportunity(cx,series,subject));
  const bind=(id=41)=>tx(cx=>bindOpportunity(cx,series,subject,id));
  const verify=()=>tx(cx=>requireOpportunity(cx,series,subject,41));
  const expected=async(stage,action,converted=false)=>{
    const s=await status();
    assert.equal(s.captor,'ARM_CAPTACION_DIGITAL');
    assert.equal(s.stage,stage);
    assert.equal(s.converted,converted);
    assert.equal(s.nextAction,action);
    return s;
  };
  const rejects=(promise,code)=>assert.rejects(promise,{code});
  await rejects(create(),'OFF');
  process.env.GUEST_ARM_V156='1';
  process.env.GUEST_ARM_WITHOUT_SELLER_V156='1';
  assert.equal(await status(),null);
  await rejects(create({prospectId:0}),'INVALID');
  await rejects(create({origin:'privado'}),'INVALID');
  await rejects(create({telefono:'dato excluido'}),'INVALID');
  await rejects(create({originRef:'sin referencia'}),'INVALID');
  await rejects(create({captor:'otro'}),'INVALID');
  await assert.rejects(tx(async cx=>{await captureOpportunity(cx,series,subject,capture);throw Error('Corte')}),/Corte/);
  assert.equal(await status(),null);
  const [a,b]=await Promise.all([create(),create()]);
  assert.deepEqual(a,b);
  assert.equal((await expected('prospecto','asesorar')).accountId,null);
  await rejects(create({origin:'web'}),'CHECK');
  await rejects(create({originRef:ref()}),'CHECK');
  await rejects(create({prospectId:502}),'CHECK');
  await rejects(create({commerce:ref()}),'CHECK');
  await rejects(create({},series,ref()),'CHECK');
  await rejects(create({prospectId:502},ref()),'CHECK');
  await rejects(create({commerce:ref()},ref()),'CHECK');
  const other=ref();
  await create({prospectId:502,commerce:ref(),originRef:ref()},other);
  assert.equal((await sql('SELECT COUNT(*) n FROM arm_bandeja'))[0].n,2);
  await rejects(tx(cx=>opportunityStatus(cx,series,ref())),'CHECK');
  await rejects(bind(),'ACCOUNT');
  await Promise.all([signup(),signup()]);
  assert.equal((await create()).stage,'alta_solicitada');
  await expected('alta_solicitada','validar_alta');
  assert.equal((await tx(cx=>opportunityStatus(cx,other,subject))).stage,'prospecto');
  console.log('PASS · Reintentos, origen verificable y dos comercios del mismo titular sin mezclar identidades.');
  // Cambios de capacidad del ERP limitados a esta base nueva e independiente.
  await pool.query('ALTER TABLE clientes MODIFY vendedor_id INT NULL, ADD COLUMN prospecto_id BIGINT NULL');
  await pool.query('ALTER TABLE pedido_preliminar MODIFY vendedor_id INT NULL, MODIFY cliente_id INT NULL');
  await sql("INSERT INTO clientes(id,habilitado,razon_social,vendedor_id,prospecto_id) VALUES (41,1,'Prueba ARM',NULL,501)");
  const approval=ref(),expiry=Date.now()+600000;
  await rejects(bind(),'ACCOUNT');
  const ficha={prospecto_id:501,revision:2,estado:'presentada'};
  const dictamen={prospecto_id:501,revision:2,comercio:capture.commerce,titular:subject,cliente_id:41,referencia:approval,
    vence:expiry,administracion:1,ventas:1,identidad:1};
  const registrar=async(f={},d={})=>{
    const cx=await pool.getConnection();
    try{return await require('./alta.cjs').registrarAlta(cx,{...ficha,...f},{...dictamen,...d})}
    finally{cx.release()}
  };
  for(const f of [{estado:'revisar'},{estado:'borrador'},{revision:1},{dato:'excluido'}])await assert.rejects(registrar(f));
  for(const d of [{ventas:0},{administracion:0},{identidad:0},{cliente_id:37},{titular:ref()},{comercio:ref()}])
    await assert.rejects(registrar({},d));
  assert.equal((await sql('SELECT COUNT(*) n FROM arm_altas_verificadas'))[0].n,0);
  assert.deepEqual((await Promise.all([registrar(),registrar()])).sort(),['registrada','repetida']);
  await assert.rejects(registrar({revision:3},{revision:3}));
  console.log('PASS · Presentación y aprobación de la misma revisión, sin datos personales. Doble importación sin duplicados.');
  for(const flag of ['identidad','ventas','administracion']){
    await sql('UPDATE arm_altas_verificadas SET '+flag+'=0');
    await assert.rejects(registrar());
    await rejects(bind(),'ACCOUNT');
    await sql('UPDATE arm_altas_verificadas SET '+flag+'=1');
  }
  for(const [field,wrong,good] of [['vence',Date.now()-10,expiry],['comercio',ref(),capture.commerce],
    ['titular',ref(),subject],['cliente_id',37,41]]){
    await sql('UPDATE arm_altas_verificadas SET '+field+'=?',[wrong]);
    await rejects(bind(),'ACCOUNT');
    await sql('UPDATE arm_altas_verificadas SET '+field+'=?',[good]);
  }
  await sql('UPDATE clientes SET prospecto_id=502 WHERE id=41');
  await rejects(bind(),'ACCOUNT');
  await sql('UPDATE clientes SET prospecto_id=501 WHERE id=41');
  await sql('UPDATE clientes SET prospecto_id=501 WHERE id=37');
  await rejects(bind(),'ACCOUNT');
  await sql('UPDATE clientes SET prospecto_id=NULL WHERE id=37');
  await sql('UPDATE clientes SET vendedor_id=1 WHERE id=41');
  await rejects(bind(),'ACCOUNT');
  await sql('UPDATE clientes SET vendedor_id=NULL WHERE id=41');
  await sql('INSERT INTO pedido_preliminar(cliente_id,vendedor_id,prospecto_id) VALUES (NULL,NULL,501)');
  await rejects(bind(),'LEGACY');
  assert.equal((await status()).accountId,null);
  await sql('DELETE FROM pedido_preliminar WHERE prospecto_id=501');
  await Promise.all([bind(),bind()]);
  await rejects(bind(37),'ACCOUNT');
  assert.equal((await expected('habilitada','retomar_seleccion')).accountId,41);
  await verify();
  await sql('UPDATE arm_altas_verificadas SET referencia=?',[ref()]);
  await rejects(verify(),'ACCOUNT');
  await sql('UPDATE arm_altas_verificadas SET referencia=?',[approval]);
  await sql('INSERT INTO pedido_preliminar(cliente_id,vendedor_id,prospecto_id) VALUES (NULL,NULL,501)');
  await rejects(verify(),'LEGACY');
  await rejects(tx(cx=>orderOpportunity(cx,series,subject,41,99)),'LEGACY');
  await sql('DELETE FROM pedido_preliminar WHERE prospecto_id=501');
  await rejects(tx(cx=>orderOpportunity(cx,series,subject,41,99)),'CHECK');
  console.log('PASS · Alta con tres validaciones, vencimiento, revocación y conflictos de cuenta o preliminar previo.');
  const save=async cx=>{
    await requireOpportunity(cx,series,subject,41);
    const [res]=await cx.execute('INSERT INTO pedido_preliminar(cliente_id,vendedor_id) VALUES(41,NULL)');
    return orderOpportunity(cx,series,subject,41,res.insertId);
  };
  await assert.rejects(tx(async cx=>{await save(cx);throw Error('Corte')}),/Corte/);
  assert.equal((await sql('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n,0);
  const {orderId}=await tx(save);
  assert.equal((await expected('pedido_preliminar','verificar_pedido')).orderId,orderId);
  await tx(cx=>orderOpportunity(cx,series,subject,41,orderId));
  await rejects(tx(cx=>orderOpportunity(cx,series,subject,41,orderId+1)),'USED');
  await rejects(verify(),'USED');
  console.log('PASS · Reversión transaccional y un único preliminar sin vendedor ni conversión al alta.');
  // Solo las fuentes de control simulan decisiones. El conector no escribe en ellas.
  const payment=(r,state,cents=20500,first=1,cash=1,full=1,def=810)=>sql(
    'INSERT INTO arm_primeras_compras (prospecto_id,cliente_id,pedido_id,definitivo_id,revision,referencia,'+
    'estado,mercaderia_centavos_usd,primera,contado,integro) VALUES(501,41,?,?,?,?,?,?,?,?,?)',
    [orderId,def,r,ref(),state,cents,first,cash,full]);
  const pass=(r,cupo,accepted,received=0)=>sql(
    'INSERT INTO arm_pases (prospecto_id,revision_pago,revision,referencia,vendedor_id,cupo,aceptado,'+
    'historial_ref,accion_ref,recepcion_conforme) VALUES (501,8,?,?,2,?,?,?,?,?)',[r,ref(),cupo,accepted,ref(),ref(),received]);
  await sql('INSERT INTO pedidos (id,cliente_id) VALUES (810,41)');
  await sql('INSERT INTO arm_pedidos_definitivos VALUES(810,501,41,?)',[orderId]);
  await assert.rejects(payment(1,'conciliado',20500,1,1,1,801),{code:'ER_NO_REFERENCED_ROW_2'});
  let rev=0;
  for(const args of [['comprobante'],['parcial'],['conciliado',19999],['conciliado',20500,0],
    ['conciliado',20500,1,0],['conciliado',20500,1,1,0]]){
    await payment(++rev,...args);
    await expected('pago_en_revision','esperar_conciliacion');
  }
  await sql('UPDATE pedidos SET cliente_id=38 WHERE id=810');
  await payment(7,'conciliado');
  await expected('pago_en_revision','esperar_conciliacion');
  await sql('UPDATE pedidos SET cliente_id=41 WHERE id=810');
  await payment(8,'conciliado',20000);
  await expected('paga','coordinar_pase',true);
  await pass(1,0,0);
  await expected('pase_pendiente','mantener_atencion',true);
  await pass(2,1,1);
  await expected('pase_pendiente','mantener_atencion',true);
  await sql('UPDATE clientes SET vendedor_id=2 WHERE id=41');
  await expected('cartera','verificar_recepcion',true);
  await pass(3,1,1,1);
  await expected('cartera','seguimiento_cartera',true);
  await payment(9,'revertido');
  await expected('reversion','revisar_reversion');
  assert.equal((await sql('SELECT vendedor_id FROM arm_bandeja WHERE prospecto_id=501'))[0].vendedor_id,null);
  await payment(10,'conciliado');
  await expected('paga','coordinar_pase',true);
  assert.equal((await sql('SELECT COUNT(*) n FROM arm_primeras_compras'))[0].n,10);
  console.log('PASS · Pago parcial, titular incorrecto y mínimo. Solo conciliación total válida computa. Pase, entrega y reversión sin recuperar el pase previo.');
};
