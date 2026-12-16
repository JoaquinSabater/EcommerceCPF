'use strict';
// 1.6.6 · Simulación de restricciones de alta en la instancia desechable de mysql/aislado.py.
// Las tablas mínimas de captación de este ensayo no son una migración ni el esquema del ERP.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {sembrar,decision}=require('../mysql/lista.cjs');
const {registrar}=require('../erp/dictamen.cjs');
const ref=()=>randomBytes(16).toString('hex');

module.exports=async(pool,load)=>{
  const sql=async(q,args=[])=>(await pool.execute(q,args))[0];
  const [srv]=await sql('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(srv.base,/^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  await sembrar(pool);
  const ddl=stmt=>pool.query(stmt);
  await ddl('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
  await sql("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES (77,'ARM – Captación Digital',0)");
  await sql('INSERT INTO carrito_invitado_tecnico (id,vendedor_id,activo) VALUES (1,77,1)');
  await sql('UPDATE clientes SET vendedor_id=77 WHERE id=38');
  await sql('UPDATE pedidos SET vendedor_id=77 WHERE id=801 AND cliente_id=38');

  // El primer preliminar ya tuvo su definitivo 801 y remito 701 en la cuenta 38.
  await sql('INSERT INTO pedido_preliminar(id,cliente_id,vendedor_id) VALUES(501,38,77)');
  await sql(`INSERT INTO pedido_preliminar_detalle
    (pedido_preliminar_id,pedido_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario)
    VALUES(501,801,'TEST0003',100,2)`);
  await ddl(`CREATE TABLE arm_solicitudes (
    pedido_id INT NOT NULL PRIMARY KEY, cliente_id BIGINT NOT NULL UNIQUE, vendedor_id INT NOT NULL,
    UNIQUE (pedido_id,cliente_id)) ENGINE=InnoDB`);
  await ddl(`CREATE TABLE arm_cierres (
    pedido_id INT NOT NULL PRIMARY KEY, cliente_id BIGINT NOT NULL UNIQUE, vendedor_tecnico_id INT NOT NULL,
    captador VARCHAR(32) NOT NULL, FOREIGN KEY (pedido_id,cliente_id)
      REFERENCES arm_solicitudes(pedido_id,cliente_id)) ENGINE=InnoDB`);
  await ddl(`ALTER TABLE carrito_invitado_acuses MODIFY pedido_id INT NOT NULL,
    ADD contenido JSON NOT NULL, ADD UNIQUE (cliente_id),
    ADD FOREIGN KEY (pedido_id,cliente_id) REFERENCES arm_solicitudes(pedido_id,cliente_id)`);
  await ddl(`CREATE TRIGGER prueba_alta_inmutable BEFORE UPDATE ON carrito_invitado_acuses
    FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Alta inmutable'`);
  await sql('INSERT INTO arm_solicitudes VALUES(501,38,77)');
  await sql("INSERT INTO arm_cierres VALUES(501,38,77,'ARM_CAPTACION_DIGITAL')");
  await sql(`INSERT INTO carrito_invitado_acuses(cart_id,cliente_id,huella,pedido_id,contenido)
    VALUES(UNHEX(?),38,?,501,JSON_OBJECT('pedido',501,'totalCentavos',20000))`,[ref(),randomBytes(32)]);
  await assert.rejects(sql('UPDATE carrito_invitado_acuses SET huella=? WHERE pedido_id=501',[randomBytes(32)]),
    {code:'ER_SIGNAL_EXCEPTION'});
  for(const file of ['acuses.sql','../accountNotices165/avisos.sql']){
    await ddl(fs.readFileSync(path.join(__dirname,file),'utf8'));
  }
  Object.assign(process.env,{GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',
    GUEST_ARM_V156:'1',GUEST_ARM_TECHNICAL_V157:'1',GUEST_ARM_SELLER_ID_V157:'77'});
  const resolve=async data=>{
    const cx=await pool.getConnection();
    try{return await registrar(cx,data)}finally{cx.release()}
  };
  assert.equal(await resolve({...decision(38,2),vendedor_id:77}),'verificada');
  const original=()=>Promise.all([
    sql('SELECT * FROM carrito_invitado_acuses'),sql('SELECT * FROM arm_solicitudes'),sql('SELECT * FROM arm_cierres'),
    sql('SELECT * FROM pedido_preliminar WHERE id=501'),sql('SELECT * FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=501'),
    sql('SELECT * FROM clientes ORDER BY id'),sql('SELECT * FROM clientes_auth ORDER BY id'),
    sql('SELECT * FROM pedidos ORDER BY id'),sql('SELECT * FROM remitos ORDER BY id')
  ]);
  const before=await original();
  const {reviewGuest,confirmGuest}=load('@/lib/guestOrder');
  const rules={key:randomBytes(32),first:20000,repeat:0};
  const review=body=>reviewGuest(pool,38,body,rules);
  const confirm=body=>confirmGuest(38,body,rules);
  const items=[{sku:'TEST0001',cantidad:2},{sku:'TEST0002',cantidad:3}];
  const ready=async()=>{
    const selection={cartId:ref(),items};
    const {proof,expires,minimumCents,totalCents}=await review(selection);
    assert.deepEqual([minimumCents,totalCents],[0,435]);
    return {selection,ticket:{...selection,proof,expires}};
  };
  // Igual mercadería e importes, pero dos decisiones de compra diferentes.
  const purchases=[];
  for(let i=0;i<2;i++){
    const {selection,ticket}=await ready();
    const {orderId,repeated}=await confirm(ticket);
    assert.equal(repeated,false);
    assert.notEqual(orderId,501);
    const receipt=await sql(`SELECT pedido_id,cliente_id,auth_id,vendedor_id,tecnico,CAST(contenido AS CHAR) body
      FROM carrito_recompra_acuses WHERE cart_id=UNHEX(?)`,[selection.cartId]);
    assert.equal(receipt.length,1);
    const {body,...owner}=receipt[0];
    assert.deepEqual(owner,{pedido_id:orderId,cliente_id:38,auth_id:2,vendedor_id:77,tecnico:1});
    const expected=[{sku:'TEST0001',cantidad:2,centavos:75},{sku:'TEST0002',cantidad:3,centavos:95}];
    assert.deepEqual(JSON.parse(body),{pedido:orderId,items:expected,totalCentavos:435});
    assert.deepEqual(await sql(`SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,
      CAST(precio_unitario*100 AS SIGNED) centavos FROM pedido_preliminar_detalle
      WHERE pedido_preliminar_id=? AND pedido_id IS NULL ORDER BY sku`,[orderId]),expected);
    purchases.push({selection,ticket,orderId});
  }
  const [first,second]=purchases;
  assert.notEqual(first.orderId,second.orderId);
  assert.deepEqual(await original(),before);
  console.log('PASS · Dos compras idénticas con carritos distintos. Acuses completos, sin alterar alta inmutable, captación ni definitivos.');

  const state=()=>Promise.all(['pedido_preliminar','pedido_preliminar_detalle','carrito_recompra_acuses',
    'carrito_cuenta_avisos'].map(table=>sql('SELECT * FROM '+table+' ORDER BY 1')));
  const after=await state();
  assert.deepEqual(after.map(rows=>rows.length),[3,5,2,4]);
  assert.deepEqual(await review(first.selection),{recovered:true,orderId:first.orderId});
  assert.deepEqual(await confirm(first.ticket),{orderId:first.orderId,repeated:true});
  const changed=[{...items[0],cantidad:3},items[1]];
  await assert.rejects(review({...first.selection,items:changed}),{code:'USED'});
  await assert.rejects(confirm({...first.ticket,items:changed}),{code:'USED'});
  assert.deepEqual(await state(),after);
  console.log('PASS · Revisión y cierre recuperan el primer acuse aun después del segundo. La misma referencia con cantidades distintas queda rechazada.');

  assert.deepEqual(await sql('SELECT excluir_informes FROM vendedores WHERE id=77'),[{excluir_informes:0}]);
  // El ajuste de informes no habilita ni revoca una cuenta.
  await sql('UPDATE vendedores SET excluir_informes=1 WHERE id=77');
  assert.deepEqual(await review(first.selection),{recovered:true,orderId:first.orderId});
  const third=await ready();
  await sql('UPDATE vendedores SET excluir_informes=0 WHERE id=77');
  await sql('UPDATE carrito_invitado_tecnico SET activo=0 WHERE id=1');
  await assert.rejects(confirm(third.ticket),{code:'ACCOUNT'});
  await sql('UPDATE carrito_invitado_tecnico SET activo=1 WHERE id=1');
  await sql("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES (78,'ARM – Captación Digital',1)");
  await assert.rejects(review(third.selection),{code:'ACCOUNT'});
  await sql("UPDATE vendedores SET nombre='Otro de ensayo' WHERE id=78");
  assert.deepEqual(await state(),after);
  console.log('PASS · Con 0 o 1 se conserva el ARM. Reserva desactivada y nombre duplicado bloqueados sin avisos ni pedidos nuevos.');
  await sql("UPDATE articulos SET precio_venta=0.80 WHERE codigo_interno='TEST0001'");
  await assert.rejects(confirm(third.ticket),{code:'CHANGED'});
  await sql("UPDATE articulos SET precio_venta=0.75 WHERE codigo_interno='TEST0001'");
  assert.equal(await resolve({cliente_id:38,revision:3,revocar:true}),'revocada');
  await assert.rejects(review(third.selection),{code:'ACCOUNT'});
  await assert.rejects(confirm(third.ticket),{code:'ACCOUNT'});
  assert.deepEqual(await state(),after);
  assert.deepEqual(await original(),before);
  console.log('PASS · Cambio de precio o revocación entre revisión y cierre impiden la tercera compra sin efectos parciales.');
};
