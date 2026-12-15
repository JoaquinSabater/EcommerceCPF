'use strict';
// Ensayo web directo en un contexto móvil limpio, sin cuenta ni vínculo de WhatsApp.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const path=require('node:path');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const {completar,revisar,verificarAlta,stockAntes}=require('./verificar-ficha.cjs');
const parcial={
  business:'Comercio de ensayo',cuit:'30000000015',contact:'Contacto de prueba',
  phone:'1100000041',email:'ensayo@example.invalid',address:'Calle de prueba 123',
  city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000',
  nombre:'Nombre web',apellido:'Apellido web',provincia_id:101,localidad_id:501,condicion_iva_id:71
};
const completo={...parcial,cuit:'30000000031',phone:'1100000042',email:'completo@example.invalid',
  business:'Ensayo completo',nombre:'Nombre completo',apellido:'Apellido de muestra',condicion_iva_id:72};

async function preparar(pool){
  const [[srv]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(srv.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  assert(['OFF','DISABLED'].includes(srv.eventos));
  // El ensayo de diseños esconde PROTEC20. Restituimos el catálogo sintético original.
  const codes=items.map(i=>i.sku);
  assert.deepEqual(codes,Array.from({length:20},(_,i)=>'PROTEC'+String(i+1).padStart(2,'0')));
  const [known]=await pool.query('SELECT codigo_interno,item_id FROM articulos WHERE codigo_interno IN (?) ORDER BY codigo_interno',[codes]);
  assert.deepEqual(known.map(r=>r.codigo_interno),codes);
  assert(known.every(r=>[3,1581,1582,1583,1584,1585].includes(r.item_id)));
  await pool.query('UPDATE articulos SET item_id=3 WHERE item_id IN (1581,1582,1583,1584,1585) AND codigo_interno IN (?)',[codes]);
}
async function run({page,origin,pool}){
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GUEST_PENDING_V158,'1');
  assert.equal(page.viewportSize().width,390);
  await preparar(pool);
  const rapido=process.env.GUEST_QUICK_V160==='1'?require('../integral/rapido.cjs'):null;
  if(rapido)await rapido.variantes(pool);
  const query=async(q,args=[])=>(await pool.execute(q,args))[0];
  const count=async()=>Number((await query('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n);
  const before=await count();
  const button=name=>page.getByRole('button',{name,exact:true});
  const title=name=>page.getByRole('heading',{name,exact:true});
  const field=name=>page.locator('[name="'+name+'"]');
  const card=page.locator(rapido?'.gridCards article, [data-quick-sku]':'.gridCards article').first();
  const capture=async file=>page.screenshot({path:path.join(__dirname,'../whatsapp/'+file+'.png'),animations:'disabled'});
  const values=[...Object.values(parcial),...Object.values(completo)].filter(v=>typeof v==='string'&&v.length>5);
  const containsData=s=>values.some(v=>s.includes(v)||s.includes(encodeURIComponent(v))||s.includes(encodeURIComponent(v).replaceAll('%20','+')));
  let blocked=0;
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url());
    if(!containsData(req.url())){
      if(url.origin===origin)return r.fallback();
      // Único recurso remoto admisible, resuelto siempre en memoria sin salir al CDN.
      if(url.origin==='https://res.cloudinary.com'&&req.resourceType()==='image'&&req.method()==='GET'&&
        !url.search&&(url.pathname.endsWith('/productos/3/portada/muestra_3.jpg')||
          (rapido&&url.pathname.endsWith('/productos/1581/portada/alba.jpg')))&&
        !containsData(JSON.stringify(req.headers()))){
        return r.fulfill({contentType:'image/svg+xml',body:rapido?rapido.foto(url.pathname):
          '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><circle cx="50" cy="40" r="30" fill="#bacad9"/></svg>'});
      }
    }
    blocked++;
    return r.abort();
  });
  async function privacy(){
    const saved=await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage,location.href,history.state]));
    assert(!containsData(saved)&&!containsData(JSON.stringify(await page.context().cookies())),'Ficha guardada en el navegador');
    assert.equal(blocked,0,'Intento de salida a terceros o datos del formulario en la URL');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Desborde horizontal en móvil');
  }
  async function open(){
    await card.waitFor();
    if(!await page.locator('aside.shown').count())await button('Abrir carrito').click();
  }
  async function review(selection,profile){
    if(rapido&&selection.length===20&&profile===parcial){
      // El carrito que pasa a la ficha y al ERP es el que se cargó desde cero en la interfaz.
      await rapido.run({page,origin,pool,capture});
    }else{
      const cart={cartId:randomBytes(16).toString('hex'),items:selection,until:Date.now()+3600000};
      await page.evaluate(data=>sessionStorage.setItem('cpf.invitado.v1',JSON.stringify(data)),cart);
      await page.reload();
    }
    await open();
    await button('Comprar como invitado').click();
    await title('Datos para tu pedido').waitFor();
    assert.equal(await page.locator('input[type=password]').count(),0);
    if(selection.length===1){
      await button('Volver a cargar').waitFor();
      assert(await button('Revisar pedido').isDisabled());
      await button('Volver a cargar').click();
    }
    await completar(page,profile,{cambiarProvincia:selection.length===1});
    await field('addressConfirmed').check();
    await privacy();
    await button('Revisar pedido').click();
    await title('Revisá tu pedido').waitFor();
    await revisar(page,profile);
    if(selection.length===20&&profile===parcial){
      await page.locator('main dl').screenshot({path:path.join(__dirname,'../whatsapp/08-datos.png'),animations:'disabled'});
    }
    assert(await button('Confirmar pedido').isDisabled());
    await privacy();
  }
  await page.goto(origin+'/invitado');
  await card.waitFor();
  const api=origin+'/api/invitado/catalogos';
  const consultar=(query='',method='GET')=>page.evaluate(async ({url,method})=>{
    const res=await fetch(url,{method,credentials:'omit',cache:'no-store'});
    return {status:res.status,control:res.headers.get('cache-control'),datos:res.ok?await res.json():null};
  },{url:api+query,method});
  const base=await consultar();
  assert.equal(base.status,200);
  assert.match(base.control,/no-store/);
  assert.deepEqual(base.datos,{
    provincias:[{id:101,nombre:'Buenos Aires'},{id:102,nombre:'Provincia de ensayo'}],
    iva:[{id:72,descripcion:'Otra condición'},{id:71,descripcion:'Régimen de ensayo'}]
  });
  assert.deepEqual((await consultar('?provincia_id=102')).datos,{
    localidades:[{id:503,nombre:'Ciudad de ensayo',provincia_id:102,codigopostal:'9000'}]
  });
  for(const invalido of ['?provincia_id=0','?provincia_id=1.5','?provincia_id=101&provincia_id=102','?cliente=1'])
    assert.equal((await consultar(invalido)).status,400);
  assert.equal((await consultar('','POST')).status,405);
  console.log('PASS · Catálogos de consulta, sin caché, limitados a los campos de la ficha y a la provincia solicitada. Parámetros improcedentes y escritura rechazados.');
  // El primer intento falla. La tienda debe ofrecer el reintento sin inventar valores.
  await page.route(api,route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1});
  await review(items.slice(0,1),parcial);
  await page.getByRole('alert').filter({hasText:/mínimo/}).waitFor();
  assert(await field('accepted').isDisabled());
  await button('Volver al carrito').click();
  await card.waitFor();
  assert.equal(await count(),before);
  console.log('PASS · Web móvil. Cambio de provincia borra la localidad homónima y exige reconfirmar la dirección. IVA sin valor inicial, ficha y precios visibles antes de aceptar.');
  const {probarCompleto,probarParciales,recargarEstado}=require('./simular-erp.cjs');
  if(process.env.GUEST_STOCK_V162==='1'){
    const stock=require('../integral/faltantes.cjs');
    const cart={cartId:randomBytes(16).toString('hex'),items,until:Date.now()+3600000};
    await page.evaluate(data=>sessionStorage.setItem('cpf.invitado.v1',JSON.stringify(data)),cart);
    await page.reload();await open();
    await stock.start({page,pool,capture,web:true});
    await review(items,completo);
    await stock.late({page,pool,profile:completo});
    assert.equal(await count(),before);
    await card.waitFor();
  }
  for(const profile of [parcial,completo]){
    const auto=profile===completo;
    const disponibles=await stockAntes(pool);
    // El segundo comercio ya estaba calificado, sin cliente ni oportunidad asociada.
    if(auto)await query(`INSERT INTO prospectos(id,cuit,email,telefono,vendedor_id,provincia_id,convertido)
      VALUES(8800,?,?,?,901,NULL,0)`,['30-00000003-1',profile.email.toUpperCase(),'(11) 0000-0042']);
    await review(items,profile);
    await page.getByText('20 códigos · 83 unidades',{exact:true}).waitFor();
    await page.getByText('USD 205,00',{exact:true}).waitFor();
    if(process.env.GUEST_ARS_V161==='1')await require('../integral/pesos.cjs').revision(page,'Web');
    assert.equal(await page.locator('main li').count(),20);
    await field('accepted').check();
    if(!auto)await capture('09-web-revision');
    await button('Confirmar pedido').click();
    const receipt=page.getByText(/Pedido preliminar · Nº\s*\d+/).first();
    await receipt.waitFor();
    await privacy();
    const rows=await query(`SELECT s.pedido_id,s.total_centavos,c.habilitado,c.vendedor_id,p.prospecto_id,t.estado,x.captador
      FROM arm_solicitudes s JOIN clientes c ON c.id=s.cliente_id AND c.vendedor_id=s.vendedor_id
      JOIN pedido_preliminar p ON p.id=s.pedido_id AND p.cliente_id=c.id AND p.vendedor_id=c.vendedor_id
      JOIN arm_cierres x ON x.pedido_id=p.id AND x.vendedor_tecnico_id=c.vendedor_id AND x.canal='web' AND x.origen='web'
      JOIN arm_pendientes t ON t.pedido_id=p.id
      JOIN carrito_invitado_acuses a ON a.pedido_id=p.id AND a.cliente_id=c.id
      WHERE s.canal='web' AND c.email=? AND c.cuit_dni=?`,[profile.email,profile.cuit]);
    assert.equal(rows.length,1);
    const row=rows[0],id=row.pedido_id;
    await verificarAlta(pool,id,profile,'web',20);
    if(auto){
      assert.deepEqual(await query('SELECT crm_id FROM arm_solicitudes WHERE pedido_id=?',[id]),[{crm_id:8800}]);
      console.log('PASS · Web. Vinculación del mismo prospecto CRM con formato normalizado. Se completa la provincia pendiente.');
    }
    assert.equal(Number(row.total_centavos),20500);
    assert.equal(Number(row.habilitado),0);
    assert.equal(Number(row.vendedor_id),901);
    assert.equal(row.prospecto_id,null);
    assert.equal(row.estado,'pendiente');
    assert.equal(row.captador,'ARM_CAPTACION_DIGITAL');
    const detail=await query('SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,precio_unitario precio FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY articulo_codigo_interno',[id]);
    assert.deepEqual(detail.map(r=>[r.sku,Number(r.cantidad),Math.round(Number(r.precio)*100)]),
      finalItems.map(r=>[r.sku,r.cantidad,r.unitCents]));
    const checkId=async()=>assert.equal(Number(/Nº\s*(\d+)/.exec(await receipt.innerText())?.[1]),Number(id));
    await checkId();
    await page.reload();
    await open();
    await receipt.waitFor();
    await checkId();
    await privacy();
    if(!auto)await capture('10-web-recibo');
    const probar=auto?probarCompleto:probarParciales;
    await probar(pool,id,'web',async estado=>{
      await recargarEstado(page,'guestStatus',id,estado,open);
      await checkId();
      await privacy();
      await capture(auto?'16-web-automatico':{aprobado:'11-web-aprobado',parcial:'12-web-parcial',completo:'13-web-completo'}[estado]);
    },disponibles);
    assert.equal(await count(),before+(auto?2:1));
    assert.equal((await query('SELECT pedido_id FROM carrito_invitado_acuses WHERE pedido_id=?',[id])).length,1);
    if(!auto)await button('Volver a la tienda').click();
  }
  console.log('PASS · Web móvil con dos comercios. Mínimo, 20 códigos / 83 unidades / USD 205 por recorrido, ficha sin persistencia ni salida externa, alta inhabilitada y acuse único por comercio al recargar.');
}
module.exports={run};
