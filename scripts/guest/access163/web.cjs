'use strict';
// Compra sintética. El enlace se toma de la bandeja ficticia después del cierre del carrito.
const assert=require('node:assert/strict'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {accessPath}=require('../notices163/banco.cjs');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
exports.run=async({create,pool,origin})=>{
  await laboratorio(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const [r]=await pool.query(`SELECT s.pedido_id,c.cuit_dni,s.cliente_id FROM arm_solicitudes s
    JOIN clientes c ON c.id=s.cliente_id AND c.habilitado=1 WHERE s.canal='web' ORDER BY s.pedido_id`);
  assert.equal(r.length,2);
  const [other,customer]=r;
  const link=accessPath(customer.pedido_id),otherLink=accessPath(other.pedido_id);
  assert.ok(link&&otherLink&&link!==otherLink);
  const secret=randomBytes(16).toString('hex');
  const page=await create(390);
  const open=async p=>{
    await page.goto('about:blank');
    await page.goto(origin+p);
    await page.locator('input[name=repeat]').waitFor();
    assert(await page.evaluate(()=>!location.hash&&!location.search));
  };
  const submit=async(cuit,expected)=>{
    await page.locator('input[name=cuit]').fill(cuit);
    await page.locator('input[name=password]').fill(secret);
    const setup=page.locator('input[name=repeat]');
    if(await setup.count())await setup.fill(secret);
    const [res]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/invitado/activar'),
      page.locator('button[type=submit]').click()]);
    if(res.status()!==expected){
      const headers=await res.request().allHeaders();
      assert.fail('Tienda activación · estado '+res.status()+' esperado '+expected+
        ', mismo origen '+(headers.origin===origin)+', contexto '+(headers['sec-fetch-site']==='same-origin'));
    }
    assert.match(res.headers()['cache-control'],/no-store/);
    if(expected!==200)await page.locator('main [role=alert]').waitFor();
  };
  const count=async customerId=>(await pool.execute('SELECT COUNT(*) n FROM clientes_auth WHERE cliente_id=?',[customerId]))[0][0].n;
  await pool.execute('UPDATE arm_acceso_163 SET vence=? WHERE pedido_id=?',[Date.now()-1000,other.pedido_id]);
  await open(otherLink);
  await submit(other.cuit_dni,403);
  assert.equal(Number(await count(other.cliente_id)),0);
  await open(link);
  await submit(other.cuit_dni,403);
  await submit(customer.cuit_dni,200);
  await page.getByText(/Ya creaste tu clave/).waitFor();
  await open(link);
  await submit(customer.cuit_dni,403);
  assert.equal(Number(await count(customer.cliente_id)),1);
  await page.getByRole('button',{name:'Ya tengo clave'}).click();
  await submit(other.cuit_dni,403);
  await submit(customer.cuit_dni,200);
  await page.getByText('Solicitud Nº '+customer.pedido_id,{exact:true}).waitFor();
  await page.getByText(/20 de 20 códigos registrados/).waitFor();
  await page.locator('main summary').click();
  const labels=await page.locator('main li span:first-child').allTextContents();
  assert.deepEqual(labels.sort(),finalItems.map(x=>x.sku+' × '+x.cantidad).sort());
  if(process.env.GUEST_ARS_V161==='1'){
    await page.locator('main [data-ars]').first().waitFor();
    const notice=await page.locator('main [data-rate-notice] > div').boundingBox();
    assert(notice&&notice.width>180&&notice.height<150,'Tienda activación · ancho del aviso de cotización');
  }
  await page.evaluate(()=>window.scrollTo(0,0));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(__dirname,'../whatsapp/acceso-163.png'),animations:'disabled'});
  await page.evaluate(()=>{
    const then=Date.now();
    Date.now=()=>then+301000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByText(/La consulta venció/).waitFor();
  assert.equal(await page.locator('main li').count(),0);
  assert.equal(await page.locator('input[name=password]').inputValue(),'');
  const desktop=await create(1024);
  await desktop.goto(origin+'/invitado/activar');
  await desktop.locator('input[name=cuit]').fill(customer.cuit_dni);
  await desktop.locator('input[name=password]').fill(secret);
  await desktop.locator('button[type=submit]').click();
  await desktop.getByText('Solicitud Nº '+customer.pedido_id,{exact:true}).waitFor();
  await desktop.getByRole('button',{name:'Cerrar consulta'}).click();
  await desktop.getByRole('button',{name:'Consultar mi pedido'}).waitFor();
  console.log('PASS · Acceso 1.6.3 · Habilitación con dos firmas, enlace vencido y repetido rechazados, CUIT ajeno bloqueado. Una cuenta y sus 20 códigos. Consulta vencida y nuevo ingreso desde otro dispositivo.');
};
