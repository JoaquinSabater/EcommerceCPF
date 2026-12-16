'use strict';
// 1.6.6 · Reutilizar la primera compra web completa y su cuenta ya activada.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto'),bcrypt=require('bcryptjs');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {registrar}=require('../erp/dictamen.cjs');
const ref=()=>randomBytes(16).toString('hex');

exports.prepare=async(pool,sql)=>{
  await laboratorio(pool);
  const rows=await sql(`SELECT c.id customer,c.cuit_dni cuit,c.email,c.telefono phone,c.vendedor_id seller,
      c.prospecto_id AS crm,a.id auth_id,s.pedido_id AS alta,s.prospecto_id AS captor,f.definitivo_id AS definitivo
    FROM arm_solicitudes s JOIN clientes c ON c.id=s.cliente_id AND c.prospecto_id=s.crm_id AND c.vendedor_id=s.vendedor_id
    JOIN clientes_auth a ON a.cliente_id=c.id
    JOIN arm_pedidos_definitivos f ON f.pedido_id=s.pedido_id AND f.cliente_id=c.id
    JOIN carrito_invitado_acuses x ON x.pedido_id=s.pedido_id AND x.cliente_id=c.id
    WHERE s.canal='web' AND c.habilitado=1 AND c.vendedor_id=901`);
  assert.equal(rows.length,1);
  const {customer,cuit,email,phone,seller,crm,auth_id,alta,captor,definitivo}=rows[0];
  assert.equal(crm,8800);
  const credentials={cuit,password:ref()};
  // Únicamente la clave desechable de este laboratorio. No crear un segundo acceso.
  const changed=await sql('UPDATE clientes_auth SET password_hash=? WHERE id=? AND cliente_id=?',
    [await bcrypt.hash(credentials.password,8),auth_id,customer]);
  assert.equal(changed.affectedRows,1);
  return {customer,credentials,email,phone,seller,source:crm,auth_id,original:alta,captor,definitivo};
};

exports.run=async({pool,origin,sql,makePage,button,signIn,snapshot,choose,items,confirmWeb,capture},buyer)=>{
  await laboratorio(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const {customer,credentials,seller,source,auth_id,original,definitivo}=buyer;
  const before=await snapshot();
  const page=await makePage(1280,true);
  const btn=name=>button(page,name);
  await choose(page,items);
  await btn('Ingresar a mi cuenta').click();
  await signIn(page,{credentials});
  await btn('Mi cuenta · Sesión iniciada').waitFor();
  const remito=766;
  const [previous]=await sql('SELECT revision FROM carrito_invitado_revision WHERE cliente_id=?',[customer]);
  let revision=Number(previous?.revision??0);
  const decision=async(pago_conciliado,expected)=>{
    const cx=await pool.getConnection();
    try{
      const now=Date.now();
      const result=await registrar(cx,{cliente_id:customer,revision:++revision,referencia:ref(),auth_id,vendedor_id:seller,
        alta_verificada:1,condiciones_verificadas:1,recompra_verificada:1,pago_conciliado,remito_id:remito,
        comprobada:now-1000,vence:now+3600000});
      assert.equal(result,expected);
    }finally{cx.release()}
  };
  const blocked=async(action='revisar',body={cartId:ref(),items})=>{
    const res=await page.evaluate(async({action,body})=>{
      const r=await fetch('/api/invitado/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      return [r.status,(await r.json()).code];
    },{action,body});
    assert.deepEqual(res,[403,'ACCOUNT']);
    assert.deepEqual(await snapshot(),before);
  };
  // El dictamen debe corresponder al definitivo de la primera compra, con entrega y pago verificados.
  const linked=await sql('UPDATE pedidos SET remito_id=? WHERE id=? AND cliente_id=? AND vendedor_id=? AND remito_id IS NULL',
    [remito,definitivo,customer,seller]);
  assert.equal(linked.affectedRows,1);
  await sql("INSERT INTO remitos(id,pedido_id,cliente_id,tipo_remito,estado) VALUES(?,?,?,'normal','pendiente')",
    [remito,definitivo,customer]);
  await decision(1,'retenida');
  await blocked();
  await sql("UPDATE remitos SET estado='entregado' WHERE id=? AND pedido_id=?",[remito,definitivo]);
  await decision(0,'retenida');
  await blocked();
  await decision(1,'verificada');
  assert.deepEqual(await sql('SELECT vendedor_id,tecnico,recompra_verificada FROM carrito_invitado_habilitacion WHERE cliente_id=?',[customer]),
    [{vendedor_id:seller,tecnico:1,recompra_verificada:1}]);
  const [res]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/invitado/revisar'),
    btn('Revisar para confirmar').click()]);
  assert.equal(res.status(),200);
  const quote=await res.json();
  assert.deepEqual([quote.lines.length,quote.totalCents,quote.minimumCents],[20,20500,0]);
  await btn('Confirmar pedido').waitFor();
  assert.deepEqual(await snapshot(),before);
  await capture(page,'46-revision-web-arm');
  // Si el ERP rectifica la entrega después del presupuesto, la firma anterior no alcanza para comprar.
  await sql("UPDATE remitos SET estado='pendiente' WHERE id=? AND pedido_id=?",[remito,definitivo]);
  const {cartId}=res.request().postDataJSON();
  await blocked('confirmar',{cartId,items,proof:quote.proof,expires:quote.expires});
  await sql("UPDATE remitos SET estado='entregado' WHERE id=? AND pedido_id=?",[remito,definitivo]);
  const id=await confirmWeb(page,customer,before,seller);
  assert.notEqual(id,original);
  assert.deepEqual(await sql('SELECT vendedor_id,prospecto_id FROM clientes WHERE id=?',[customer]),
    [{vendedor_id:seller,prospecto_id:source}]);
  await page.context().close();
  console.log('PASS · Cuenta 1.6.6 · ARM web. Bloqueado sin entrega, sin conciliación y al retirar la entrega entre revisión y confirmación. Tras validar ambas, 20 SKU, 83 unidades, USD 205 y mínimo de recompra. Respuesta perdida y acuse recuperado. Avisos a cliente y Ventas.');
  return id;
};
