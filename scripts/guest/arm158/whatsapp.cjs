'use strict';
// Navegador + tienda efímera. El adaptador emite una selección sintética en lazo local.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const arm=require('../whatsapp/arm/index.cjs');
const ref=()=>randomBytes(16).toString('hex');
const {completar,revisar,verificarAlta,stockAntes}=require('./verificar-ficha.cjs');
const prospect=503,crm=8503;
const perfil={
  business:'Comercio de prueba móvil',cuit:'30'+'00000002'+'3',contact:'Contacto de ensayo',
  phone:'1100000053',email:'movil@example.invalid',address:'Calle de ensayo 503',
  city:'Ciudad de muestra',province:'Buenos Aires',zip:'8000',
  nombre:'Nombre móvil',apellido:'Apellido móvil',provincia_id:101,localidad_id:502,condicion_iva_id:72
};

async function run({origin,pool,armPost,create,post,btn,capture}){
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const [[srv]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(srv.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  assert(['OFF','DISABLED'].includes(srv.eventos));
  const sql=async(q,params=[])=> (await pool.execute(q,params))[0];
  const contar=async()=>Number((await sql('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n);
  const previos=await contar();
  const disponibles=await stockAntes(pool);
  const ids={series:ref(),subject:ref(),revision:1,
    capture:{prospectId:prospect,commerce:ref(),origin:'campana',originRef:ref()}};
  const command=action=>arm.command(action,ids);
  const {opportunity}=await armPost(command('register'));
  assert.equal(opportunity.stage,'prospecto');
  await sql('INSERT INTO prospectos(id,cuit,email,telefono,vendedor_id,provincia_id,convertido) VALUES(?,?,?,?,901,101,0)',
    [crm,perfil.cuit,perfil.email,perfil.phone]);
  await sql('INSERT INTO arm_mapa_crm(prospecto_id,crm_id) VALUES(?,?)',[prospect,crm]);
  const {url}=await armPost(arm.issue(ids));
  assert.equal(new URL(url).origin,origin);
  const key=new URL(url).hash.slice(1);
  assert.match(key,/^[a-f0-9]{64}$/);
  const p=await create(390);
  const pesos=process.env.GUEST_ARS_V161==='1'?require('../integral/pesos.cjs'):null;
  const button=name=>btn(p,name);
  const field=name=>p.locator('[name="'+name+'"]');
  const title=name=>p.getByRole('heading',{name,exact:true});
  const sinFicha=async()=>{
    const limpio=await p.evaluate(f=>{
      const saved=JSON.stringify([sessionStorage,localStorage,document.cookie,location.href]);
      return ![f.cuit,f.email,f.phone,f.address,f.business,f.nombre,f.apellido,f.contact].some(x=>saved.includes(x));
    },perfil);
    assert(limpio,'Los datos del formulario no pueden persistir en el navegador');
  };
  await p.goto(url);
  await button('Verificar código').waitFor();
  if(pesos)assert.equal(await p.locator('[data-ars], [data-usd]').count(),0);
  const {code}=await armPost(command('code'));
  await p.getByLabel('Código de WhatsApp').fill(code);
  await button('Verificar código').click();
  await button('Comprar como invitado').waitFor();
  await p.getByText('20 códigos · 83 unidades').waitFor();
  await p.getByText('USD 205,00',{exact:true}).waitFor();
  if(pesos){
    await pesos.price(p.locator('aside[aria-label="Resumen"]'),20500);
    await pesos.lines(p.locator('[data-sku]'),'Selección verificada de WhatsApp');
    await capture(p,'24-whatsapp-ars');
  }
  if(process.env.GUEST_QUICK_V160==='1'){
    const buscar=p.getByRole('searchbox',{name:'Buscar en la selección'});
    await buscar.fill('PROTEC11');
    await p.getByText('1 de 20 artículos. El resumen incluye el pedido completo.').waitFor();
    assert.equal(await p.locator('[data-sku]').count(),1);
    assert.equal(await p.locator('[data-sku]').getAttribute('data-sku'),'PROTEC11');
    await p.getByText('USD 205,00',{exact:true}).waitFor();
    if(pesos)await pesos.price(p.locator('aside[aria-label="Resumen"]'),20500);
    await p.locator('[data-quick-progress]').filter({hasText:'Alcanzaste el mínimo'}).waitFor();
    await buscar.fill('');
    await p.locator('[data-sku]').nth(19).waitFor();
    assert.equal(await p.locator('[data-sku]').count(),20);
    console.log('PASS · WhatsApp. Filtro local del enlace verificado, mínimo y total de los 20 códigos sin alterar la selección.');
  }
  if(process.env.GUEST_STOCK_V162==='1')await require('../integral/faltantes.cjs').start({page:p,pool,capture:f=>capture(p,f)});
  await button('Comprar como invitado').click();
  await title('Datos para tu pedido').waitFor();
  assert.equal(await p.locator('input[type=password]').count(),0);
  await capture(p,'06-ficha');
  await completar(p,perfil);
  await button('Revisar pedido').click();
  await p.getByText('Confirmá el domicilio para continuar.',{exact:true}).waitFor();
  await field('addressConfirmed').check();
  await field('address').fill('Calle de ensayo 504');
  assert(!await field('addressConfirmed').isChecked());
  await field('address').fill(perfil.address);
  await field('addressConfirmed').check();
  await button('Revisar pedido').click();
  await title('Revisá tu pedido').waitFor();
  await revisar(p,perfil);
  await p.getByText('20 códigos · 83 unidades',{exact:true}).waitFor();
  await p.getByText('USD 205,00',{exact:true}).waitFor();
  if(pesos)await pesos.revision(p,'WhatsApp');
  assert.equal(await p.locator('main li').count(),20);
  assert(await button('Confirmar pedido').isDisabled());
  await field('accepted').check();
  await button('Corregir datos').click();
  await title('Datos para tu pedido').waitFor();
  const endpoint=origin+'/api/invitado/seleccion';
  const segunda=p.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().action==='guestReview');
  await button('Revisar pedido').click();
  await title('Revisá tu pedido').waitFor();
  await revisar(p,perfil);
  assert(!await field('accepted').isChecked());
  assert(await button('Confirmar pedido').isDisabled());
  assert.equal(await contar(),previos);
  assert.equal((await sql('SELECT id FROM clientes WHERE prospecto_id IN (?,?)',[prospect,crm])).length,0);
  await sinFicha();
  console.log('PASS · WhatsApp. Ficha sin clave, domicilio confirmado tras cambiarlo y revisión de 20 códigos sin crear cuenta ni pedido.');

  const respuesta=await segunda;
  const solicitud=respuesta.request().postDataJSON();
  assert.deepEqual(solicitud.profile,perfil);
  const {proof,expires}=await respuesta.json();
  const original={...solicitud,action:'guestConfirm',proof,expires,accepted:true};
  // El prospecto que se consultó durante la revisión debe seguir siendo el mismo al confirmar.
  for(const [columna,otro,correcto] of [['vendedor_id',1,901],['telefono','1100000999',perfil.phone],['convertido',1,0]]){
    const cambiar=v=>sql('UPDATE prospectos SET '+columna+'=? WHERE id=?',[v,crm]);
    await cambiar(otro);
    try{
      assert.equal((await post(p,original,403)).code,'ACCOUNT');
      assert.equal(await contar(),previos);
      assert.equal((await sql('SELECT id FROM clientes WHERE prospecto_id=?',[crm])).length,0);
    }finally{await cambiar(correcto)}
  }
  console.log('PASS · WhatsApp. Un vendedor distinto, una identidad diferente o un prospecto ya convertido impiden confirmar la revisión.');
  let enviados=0,consultas=0,numero;
  const interceptar=async route=>{
    const body=route.request().postDataJSON();
    if(body.action==='guestStatus')consultas++;
    if(body.action!=='guestConfirm')return route.continue();
    enviados++;
    const response=await route.fetch({maxRetries:0});
    if(response.status()!==200)return route.fulfill({response});
    numero=(await response.json()).orderId;
    return route.abort('failed');
  };
  await p.route(endpoint,interceptar);
  await field('accepted').check();
  await button('Confirmar pedido').click();
  await button('Verificar envío').waitFor();
  assert(Number.isSafeInteger(numero)&&numero>0);
  assert.equal(await contar(),previos+1);
  assert.equal(await button('Confirmar pedido').count(),0);
  const acuse=async()=>{
    await p.getByText(new RegExp('Pedido preliminar · Nº\\s*'+numero+'\\b')).first().waitFor();
    await p.getByText(/Ventas y Administración/).first().waitFor();
    await sinFicha();
  };
  await button('Verificar envío').click();
  await acuse();
  assert.equal(enviados,1);
  assert.equal(consultas,1);
  await p.unroute(endpoint,interceptar);
  await p.reload();
  await acuse();
  await capture(p,'07-acuse');
  const recuperado=await post(p,{ref:key,action:'open'});
  assert.equal(recuperado.orderId,numero);
  assert.equal(await contar(),previos+1);
  await verificarAlta(pool,numero,perfil,'whatsapp',20);
  const clientes=await sql('SELECT id,habilitado,vendedor_id FROM clientes WHERE prospecto_id=?',[crm]);
  assert.equal(clientes.length,1);
  assert.equal(clientes[0].habilitado,0);
  assert.equal(clientes[0].vendedor_id,901);
  const cliente=clientes[0].id;
  assert.equal((await sql('SELECT id FROM clientes_auth WHERE cliente_id=?',[cliente])).length,0);
  const preliminares=await sql('SELECT id,vendedor_id FROM pedido_preliminar WHERE cliente_id=?',[cliente]);
  assert.deepEqual(preliminares,[{id:numero,vendedor_id:901}]);
  const acuses=await sql('SELECT pedido_id FROM carrito_invitado_acuses WHERE cliente_id=?',[cliente]);
  assert.deepEqual(acuses,[{pedido_id:numero}]);
  const solicitudes=await sql(
    'SELECT s.pedido_id,s.total_centavos,s.canal,o.captador,o.origen,p.estado FROM arm_solicitudes s '+
    'JOIN arm_oportunidades o ON o.prospecto_id=s.prospecto_id AND o.cliente_id=s.cliente_id AND o.pedido_id=s.pedido_id '+
    'JOIN arm_pendientes p ON p.pedido_id=s.pedido_id WHERE s.prospecto_id=? AND s.cliente_id=?',[prospect,cliente]);
  assert.equal(solicitudes.length,1);
  const s=solicitudes[0];
  assert.equal(s.pedido_id,numero);
  assert.equal(s.canal,'whatsapp');assert.equal(s.origen,'campana');
  assert.equal(s.captador,'ARM_CAPTACION_DIGITAL');assert.equal(s.estado,'pendiente');
  assert.equal(Number(s.total_centavos),20500);
  const detalle=await sql('SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,precio_unitario precio '+
    'FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY sku',[numero]);
  assert.equal(detalle.length,20);
  assert.deepEqual(detalle.map(d=>({sku:d.sku,cantidad:Number(d.cantidad),unitCents:Math.round(Number(d.precio)*100)})),arm.finalItems);
  assert.equal(detalle.reduce((a,d)=>a+Number(d.cantidad),0),83);
  assert.equal(detalle.reduce((a,d)=>a+Number(d.cantidad)*Math.round(Number(d.precio)*100),0),20500);
  console.log('PASS · Compra invitada desde WhatsApp. Tras perder la respuesta, consulta y recarga recuperan un único preliminar y acuse. Cliente inhabilitado sin clave, 20 códigos, 83 unidades, USD 205. Pendiente de las dos validaciones.');
  const {probarParciales,recargarEstado}=require('./simular-erp.cjs');
  await probarParciales(pool,numero,'whatsapp',async estado=>{
    await recargarEstado(p,'open',numero,estado);
    const reintento=await post(p,original);
    assert.equal(reintento.orderId,numero);
    assert.equal(reintento.recovered,true);
    await sinFicha();
    if(estado!=='aprobado')await capture(p,estado==='parcial'?'14-whatsapp-parcial':'15-whatsapp-completo');
  },disponibles);
  assert.equal(await contar(),previos+1);
  const [final]=await sql(`SELECT JSON_UNQUOTE(JSON_EXTRACT(ficha_original,'$.contact')) anterior,
    JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.contact')) actual FROM arm_solicitudes WHERE pedido_id=?`,[numero]);
  assert.equal(final.anterior,perfil.contact);
  assert.notEqual(final.actual,perfil.contact);
  assert.equal((await sql('SELECT pedido_id FROM carrito_invitado_acuses WHERE cliente_id=?',[cliente])).length,1);
  console.log('PASS · WhatsApp. El intento original recupera el mismo acuse tras la corrección en ERP, la segunda firma y las dos tandas. El contacto inicial se conserva.');
  return {orderId:numero,customerId:cliente};
}
module.exports={run};
