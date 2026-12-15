'use strict';
// 1.5.10 · Aserciones compartidas por los bancos desechables. Datos ficticios.
const assert=require('node:assert/strict');

async function completar(page,ficha,{cambiarProvincia=false}={}){
  const campo=name=>page.locator('[name="'+name+'"]');
  const provincia=campo('provincia_id'),localidad=campo('localidad_id'),iva=campo('condicion_iva_id');
  assert.equal(await provincia.inputValue(),'');
  assert.equal(await localidad.inputValue(),'');
  assert(await localidad.isDisabled());
  assert.equal(await iva.inputValue(),'','El comprador debe elegir su condición fiscal');
  for(const [clave,valor] of Object.entries(ficha)){
    if(typeof valor==='string'&&!['city','province'].includes(clave))await campo(clave).fill(valor);
  }
  if(cambiarProvincia){
    // El padrón tiene dos ciudades con el mismo nombre, en provincias distintas.
    await provincia.selectOption('102');
    await localidad.selectOption('503');
    assert.equal(await localidad.locator('option[value="501"]').count(),0);
    await campo('addressConfirmed').check();
  }
  await provincia.selectOption(String(ficha.provincia_id));
  assert.equal(await localidad.inputValue(),'');
  assert(!await campo('addressConfirmed').isChecked());
  await localidad.selectOption(String(ficha.localidad_id));
  assert.equal(await localidad.locator('option[value="503"]').count(),0);
  assert.equal(await iva.inputValue(),'');
  await iva.selectOption(String(ficha.condicion_iva_id));
}

async function revisar(page,ficha){
  const texto=await page.locator('main dl').allInnerTexts();
  const resumen=texto.join(' ');
  for(const [clave,valor] of Object.entries(ficha)){
    if(typeof valor==='string')assert(resumen.includes(valor),'Falta revisar '+clave);
  }
  assert(resumen.includes(ficha.condicion_iva_id===71?'Régimen de ensayo':'Otra condición'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Desborde al revisar la ficha');
}

async function verificarAlta(pool,pedido,ficha,canal,n){
  assert.equal(Object.keys(ficha).length,14);
  const [rows]=await pool.execute(`SELECT s.ficha,s.ficha_original,s.prospecto_id,s.crm_id,
    s.nombre,s.apellido,s.provincia_id,s.localidad_id,s.condicion_iva_id,
    c.razon_social business,c.cuit_dni cuit,c.contacto contact,c.telefono phone,c.email,c.domicilio address
    FROM arm_solicitudes s
    JOIN clientes c ON c.id=s.cliente_id AND c.habilitado=0 AND c.vendedor_id=s.vendedor_id
      AND c.prospecto_id=s.crm_id AND c.nombre=s.nombre AND c.apellido=s.apellido
      AND c.localidad_id=s.localidad_id AND c.condicion_iva_id=s.condicion_iva_id
    JOIN prospectos r ON r.id=s.crm_id AND r.provincia_id=s.provincia_id AND r.convertido=1
    JOIN pedido_preliminar p ON p.id=s.pedido_id AND p.cliente_id=c.id
      AND p.estado IS NULL AND p.estado_preliminar='pendiente' AND p.categoria_principal_id=1
    JOIN arm_cierres x ON x.pedido_id=p.id AND x.prospecto_id=s.prospecto_id
      AND x.canal=s.canal AND x.cliente_id=c.id AND x.vendedor_tecnico_id=c.vendedor_id
    JOIN carrito_invitado_acuses a ON a.pedido_id=p.id AND a.cliente_id=c.id AND a.cart_id=UNHEX(s.intento)
      AND a.huella=UNHEX(s.huella)
    WHERE s.pedido_id=? AND s.canal=? AND s.vendedor_id=901`,[pedido,canal]);
  assert.equal(rows.length,1,'Falta algún vínculo o el preliminar no está retenido');
  const {ficha:actual,ficha_original,prospecto_id,crm_id,...columnas}=rows[0];
  const leer=v=>typeof v==='string'?JSON.parse(v):v;
  assert.deepEqual(leer(actual),ficha);
  assert.deepEqual(leer(ficha_original),ficha);
  for(const [clave,valor] of Object.entries(columnas))assert.equal(valor,ficha[clave],clave);
  assert.notEqual(prospecto_id,crm_id,'La referencia de la oportunidad no sustituye la clave del CRM de la muestra');
  if(canal==='whatsapp')assert.deepEqual([prospecto_id,crm_id],[503,8503]);
  const [lineas]=await pool.execute('SELECT estado_detalle,pedido_id FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=?',[pedido]);
  assert.equal(lineas.length,n);
  assert(lineas.every(l=>l.estado_detalle===null&&l.pedido_id===null));
}

async function stockAntes(pool){
  const [rows]=await pool.query("SELECT sku,calcular_stock_fisico(sku)-calcular_stock_comprometido(sku) disponible FROM ensayo_stock WHERE sku LIKE 'PROTEC%' ORDER BY sku");
  assert.equal(rows.length,20);
  return rows;
}

module.exports={completar,revisar,verificarAlta,stockAntes};
