'use strict';
// Ensayo integral de atribución. Las únicas escrituras se hacen sobre la base temporal.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {registrarTecnico}=require('./registro.cjs');
const {registrarAlta}=require('../arm156/alta.cjs');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const one=async(q,args=[])=>{const rows=await sql(q,args);assert.equal(rows.length,1);return rows[0]};
  const instance=await one('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(instance.base,/^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(instance.offline),1);
  await require('../mysql/lista.cjs')(pool);
  const {transaction}=load('@/lib/waDraft');
  const {captureOpportunity,requestOpportunity,bindOpportunity,orderOpportunity}=load('@/lib/armOpportunity');
  const {crearPedidoPreliminar,getPedidosByCliente,getPedidosPreliminaresByCliente}=load('@/data/data');
  const tx=fn=>transaction(pool,fn);
  Object.assign(process.env,{GUEST_ARM_V156:'1',GUEST_ARM_TECHNICAL_V157:'1',GUEST_ARM_SELLER_ID_V157:'901'});
  await pool.query('ALTER TABLE clientes ADD prospecto_id BIGINT NULL');
  await pool.query('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
  await pool.query('ALTER TABLE pedido_preliminar ADD fecha_creacion DATETIME');
  await pool.query('CREATE TABLE usuarios (id INT PRIMARY KEY,username VARCHAR(32))');
  await pool.query('CREATE TABLE consolidados (id INT PRIMARY KEY,despachado INT)');
  for(const file of ['../arm156/oportunidad.sql','atribucion.sql']){
    const ddl=fs.readFileSync(path.join(__dirname,file),'utf8');
    for(const q of ddl.replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
      assert(/^CREATE (?:OR REPLACE )?(?:TABLE|SQL SECURITY INVOKER VIEW) arm_/.test(q));
      await pool.query(q);
    }
  }
  const cx=await pool.getConnection();
  const series=ref(),subject=ref(),capture={prospectId:501,commerce:ref(),origin:'web',originRef:ref()};
  try{
    await sql("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES(901,'ARM – Captación Digital',0)");
    assert.equal(await registrarTecnico(cx,901),'registrado');
    assert.equal(await registrarTecnico(cx,901),'repetido');
    await assert.rejects(registrarTecnico(cx,1));
    await tx(c=>captureOpportunity(c,series,subject,capture));
    await tx(c=>requestOpportunity(c,series,subject));
    await sql("INSERT INTO clientes(id,habilitado,razon_social,vendedor_id,prospecto_id) VALUES(41,1,'Comercio de ensayo',901,501)");
    await assert.rejects(registrarTecnico(cx,901));
    const ficha={prospecto_id:501,revision:1,estado:'presentada'};
    const alta={prospecto_id:501,revision:1,comercio:capture.commerce,titular:subject,cliente_id:41,
      referencia:ref(),vence:Date.now()+600000,administracion:1,ventas:1,identidad:1};
    process.env.GUEST_ARM_SELLER_ID_V157='1';
    await assert.rejects(registrarAlta(cx,ficha,alta));
    process.env.GUEST_ARM_SELLER_ID_V157='901';
    await sql('UPDATE carrito_invitado_tecnico SET activo=0 WHERE id=1');
    await assert.rejects(registrarAlta(cx,ficha,alta),/Falta habilitación/);
    await sql('UPDATE carrito_invitado_tecnico SET activo=1 WHERE id=1');
    await sql("UPDATE vendedores SET nombre='ARM – Captacion Digital' WHERE id=901");
    await assert.rejects(registrarAlta(cx,ficha,alta),/Falta habilitación/);
    await sql("UPDATE vendedores SET nombre='ARM – Captación Digital' WHERE id=901");
    assert.equal(await registrarAlta(cx,ficha,alta),'registrada');
    assert.equal((await one('SELECT excluir_informes FROM vendedores WHERE id=901')).excluir_informes,0);
  }finally{cx.release()}
  await tx(c=>bindOpportunity(c,series,subject,41));
  await assert.rejects(crearPedidoPreliminar(41,[{codigo_interno:'TEST0003',precio:2,cantidad:100}]),{code:'ACCOUNT'});
  const close=seller=>tx(async c=>{
    const [p]=await c.execute('INSERT INTO pedido_preliminar(cliente_id,vendedor_id) VALUES(41,?)',[seller]);
    return orderOpportunity(c,series,subject,41,p.insertId);
  });
  await assert.rejects(close(1),{code:'CHECK'});
  assert.equal((await one('SELECT COUNT(*) n FROM pedido_preliminar')).n,0);
  const {orderId}=await close(901);
  const checkLabel=async fn=>{
    const [item]=await fn(41);
    assert.equal(item.vendedor_nombre,'Atención digital');
    assert(!Object.hasOwn(item,'vendedor_id'));
  };
  await checkLabel(getPedidosPreliminaresByCliente);
  await sql('INSERT INTO pedidos(id,cliente_id,vendedor_id) VALUES(810,41,1)');
  await sql('INSERT INTO arm_referencias_erp VALUES(810,501,41,?)',[orderId]);
  const pay=(r,state)=>sql('INSERT INTO arm_primeras_compras (prospecto_id,cliente_id,pedido_id,definitivo_id,revision,referencia,'+
    'estado,mercaderia_centavos_usd,primera,contado,integro) VALUES(501,41,?,810,?,?,?,20500,1,1,1)',[orderId,r,ref(),state]);
  const stage=async(etapa,vendedor_id=null)=>assert.deepEqual(await one('SELECT etapa,vendedor_id FROM arm_bandeja'),{etapa,vendedor_id});
  const expect=async atribucion=>assert.deepEqual(await one('SELECT captador,vendedor_tecnico_id,vendedor_comisionable_id,atribucion FROM arm_atribucion_primera'),
    {captador:'ARM_CAPTACION_DIGITAL',vendedor_tecnico_id:901,vendedor_comisionable_id:null,atribucion});
  const classify=(r,kind)=>sql('INSERT INTO arm_clasificaciones VALUES(810,?,?,?)',[r,ref(),kind]);
  await pay(1,'conciliado');
  await stage('pago_en_revision');
  await expect('pendiente');
  await sql('UPDATE pedidos SET vendedor_id=901 WHERE id=810');
  await checkLabel(getPedidosByCliente);
  await stage('paga');
  await expect('pendiente');
  await classify(1,'asistida');await expect('pendiente');
  await classify(2,'conflicto');await expect('pendiente');
  await classify(3,'operativa');await expect('digital');
  await classify(4,'autonoma');await expect('digital');
  assert.deepEqual(await one('SELECT vendedor_id FROM clientes WHERE id=41'),{vendedor_id:901});
  assert.equal((await one('SELECT excluir_informes FROM vendedores WHERE id=901')).excluir_informes,0);
  console.log('PASS · ARM con informes activos. Reserva y alta requieren ID activo y nombre exacto. Sin comisión, reasignación ni cambio de informes.');
  const movement=(kind,cents,uid=ref())=>sql('INSERT INTO arm_aplicaciones VALUES(?,?,810,?,?)',[uid,ref(),kind,cents]);
  const m=ref();
  await movement('despacho',12000,m);
  await assert.rejects(movement('despacho',12000,m),{code:'ER_DUP_ENTRY'});
  await movement('despacho',8500);
  await movement('imputacion',20500);
  await movement('flete',300);
  await movement('percepcion',100);
  const report=()=>sql('SELECT * FROM arm_movimientos_primera ORDER BY referencia');
  const before=await report();
  assert.equal(before.length,5);
  assert(before.every(x=>x.atribucion==='digital'&&x.vendedor_comisionable_id===null));
  const pass=(r,id)=>sql('INSERT INTO arm_pases(prospecto_id,revision_pago,revision,referencia,vendedor_id,cupo,aceptado,historial_ref,accion_ref,recepcion_conforme) '+
    'VALUES(501,1,?,?,?,1,1,?,?,1)',[r,ref(),id,ref(),ref()]);
  await sql('INSERT INTO arm_receptores VALUES(901,1),(2,1)');
  await pass(1,901);await stage('pase_pendiente');
  await pass(2,1);
  await sql('UPDATE clientes SET vendedor_id=1 WHERE id=41');
  await stage('pase_pendiente');
  await sql('INSERT INTO arm_receptores VALUES(1,1)');
  await stage('cartera',1);
  assert.deepEqual(await report(),before);
  await sql('INSERT INTO pedidos(id,cliente_id,vendedor_id) VALUES(811,41,1)');
  await sql('UPDATE clientes SET vendedor_id=2 WHERE id=41');
  await stage('pase_pendiente');
  await pass(3,2);await stage('cartera',2);
  assert.deepEqual(await report(),before);
  assert.equal((await one('SELECT vendedor_id FROM pedidos WHERE id=811')).vendedor_id,1);
  await movement('devolucion',1000);
  const net=await one("SELECT SUM(IF(tipo='despacho',centavos_usd,-centavos_usd)) neto FROM arm_movimientos_primera WHERE tipo IN ('despacho','devolucion') AND atribucion='digital'");
  assert.equal(Number(net.neto),19500);
  await sql('UPDATE carrito_invitado_tecnico SET activo=0');
  await expect('digital');
  await pay(2,'revertido');await stage('reversion');await expect('pendiente');
  assert((await report()).every(x=>x.atribucion==='pendiente'&&x.vendedor_comisionable_id===null));
  console.log('PASS · Dos despachos, cobro, flete y percepción conservan su atribución tras dos pases. Devolución posterior y reversión bajo revisión. Sin liquidar.');
};
