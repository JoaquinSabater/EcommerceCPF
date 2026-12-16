'use strict';
// 1.6.6 · Login completo sobre HTTPS local. Sin claves fijas, sin datos ni destinos reales.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {chromium}=require('playwright');
const bcrypt=require('bcryptjs');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const {completar}=require('../arm158/verificar-ficha.cjs');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {foto}=require('./rapido.cjs');
const trace=msg=>console.log('PASS · Cuenta 1.6.6 · '+msg);
const profile={
  business:'Razón del formulario',cuit:'30000003308',contact:'Contacto ficticio',
  phone:'1100000330',email:'ensayo330@example.invalid',address:'Calle de prueba 330',
  city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000',
  nombre:'Nombre de ensayo',apellido:'Apellido de ensayo',provincia_id:101,localidad_id:501,condicion_iva_id:71
};
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));

exports.install=async pool=>{
  await laboratorio(pool);
  assert.equal(process.env.GUEST_ACCOUNT_V165,'1');
  for(const [file,table] of [['account165/sesion.sql','carrito_sesion_165'],
    ['recompra166/acuses.sql','carrito_recompra_acuses'],['accountNotices165/avisos.sql','carrito_cuenta_avisos']]){
    const sql=fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/^\s*--[^\n]*/gm,'').trim();
    assert(sql.startsWith('CREATE TABLE '+table+' (')&&/^[^;]+;$/.test(sql));
    await pool.query(sql);
  }
  const view=fs.readFileSync(path.join(__dirname,'../account165/bandeja.sql'),'utf8').replace(/^\s*--[^\n]*/gm,'').trim();
  assert.match(view,/^CREATE SQL SECURITY INVOKER VIEW arm_bandeja_165 AS\s+[^;]+;$/i);
  await pool.query(view);
};

exports.run=async({pool,origin})=>{
  await laboratorio(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165,'1');
  const sql=async(q,values=[])=> (await pool.execute(q,values))[0];
  // Reposición posterior a las reservas de los tres recorridos de primera compra.
  const replenished=await sql("UPDATE ensayo_stock SET fisico=comprometido+25 WHERE sku LIKE 'PROTEC%'");
  assert.equal(replenished.affectedRows,20);
  await sql("UPDATE carrito_invitado_ranking_arm SET dispersion=0 WHERE sku LIKE 'PROTEC%'");
  const password=randomBytes(20).toString('hex');
  await sql("UPDATE clientes SET cuit_dni=?,email='titular@local.invalid' WHERE id=38",[profile.cuit]);
  await sql('UPDATE clientes_auth SET password_hash=? WHERE cliente_id=38',[await bcrypt.hash(password,8)]);
  const snapshot=async()=> (await sql(`SELECT
    (SELECT COUNT(*) FROM clientes) clientes, (SELECT COUNT(*) FROM clientes_auth) accesos,
    (SELECT COUNT(*) FROM prospectos) prospectos, (SELECT COUNT(*) FROM pedidos) pedidos,
    (SELECT COUNT(*) FROM pedido_preliminar) preliminares, (SELECT COUNT(*) FROM carrito_invitado_acuses) acuses,
    (SELECT COUNT(*) FROM carrito_recompra_acuses) recompras, (SELECT COUNT(*) FROM arm_cierres) captaciones,
    (SELECT COUNT(*) FROM arm_oportunidades) oportunidades,
    (SELECT COUNT(*) FROM arm_solicitudes) altas, (SELECT COUNT(*) FROM carrito_cuenta_avisos) avisos`))[0];
  const armScenario=require('./cuenta-arm166.cjs');
  const digital=await armScenario.prepare(pool,sql);
  const firstReceipts=()=>sql('SELECT HEX(cart_id) carrito,HEX(huella) huella,cliente_id,pedido_id FROM carrito_invitado_acuses ORDER BY pedido_id');
  const originalReceipts=await firstReceipts();
  const before=await snapshot();
  assert.equal(before.recompras,0);
  assert.equal(before.avisos,0,'Los pedidos del ARM ya tienen sus avisos propios');
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  const violations=[];
  const account=origin+'/api/invitado/cuenta';
  let stage='arranque';
  const second={cuit:'30000003316',password:randomBytes(20).toString('hex')};
  const leaks=s=>[digital.credentials.password,digital.credentials.cuit,digital.email,digital.phone,second.password,second.cuit,'cuenta37@local.invalid',password,profile.cuit,
    profile.email,'titular@local.invalid',profile.phone].some(v=>s.includes(v));
  const makePage=async(width,arm=false)=>{
    const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width,height:880},hasTouch:width<600});
    // Dos orígenes de clientes ficticios en el servidor HTTPS local. Se conserva el límite de cinco ingresos por IP.
    if(arm)await context.setExtraHTTPHeaders({'x-real-ip':'192.0.2.66'});
    await context.route('**/*',r=>{
      const req=r.request(),url=new URL(req.url());
      if(!leaks(req.url())){
        if(url.origin===origin&&url.pathname!=='/api/auth/login')return r.continue();
        if(url.origin==='https://res.cloudinary.com'&&req.resourceType()==='image'&&req.method()==='GET'&&
          !url.search&&!leaks(JSON.stringify(req.headers())))return r.fulfill({contentType:'image/svg+xml',body:foto(url.pathname)});
      }
      violations.push('Destino inesperado o datos en URL');
      return r.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>violations.push(e.name));
    await page.goto(origin+'/invitado');
    await button(page,'Ingresar a mi cuenta').waitFor();
    await page.locator('[data-browse-total]').waitFor();
    return page;
  };
  const button=(where,name)=>where.getByRole('button',{name,exact:true});
  const dialog=p=>p.locator('[data-account-dialog]');
  const cart=p=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items||[]);
  const inspect=async p=>{
    const ui=await p.evaluate(()=>({
      stored:JSON.stringify([sessionStorage,localStorage,location.href,history.state,document.cookie]),
      fits:document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('main header,header [data-account-state],dialog[open]')]
        .every(e=>e.scrollWidth<=e.clientWidth+1)
    }));
    assert(!leaks(ui.stored),'Datos del comercio guardados en el navegador');
    assert(ui.fits,'Desborde a '+p.viewportSize().width+' px');
    assert.deepEqual(violations,[]);
  };
  const capture=async(p,file)=>{
    await p.evaluate(async()=>{window.scrollTo(0,0);await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    await inspect(p);
    await p.screenshot({path:path.join(__dirname,file+'.png'),animations:'disabled'});
  };
  const response=(p,action)=>p.waitForResponse(r=>r.url()===account&&r.request().method()==='POST'&&r.request().postDataJSON().action===action);
  const signIn=async(p,{wrong=false,preloaded=false,credentials={cuit:profile.cuit,password}}={})=>{
    const form=dialog(p),field=form.locator('input[name=cuit]');
    await form.waitFor();
    if(preloaded)assert.equal((await field.inputValue()).replace(/\D/g,''),profile.cuit);
    else await field.fill(credentials.cuit);
    await form.locator('input[name=password]').fill(wrong?randomBytes(18).toString('hex'):credentials.password);
    const [res]=await Promise.all([response(p,'login'),form.locator('button[type=submit]').click()]);
    assert.equal((await res.request().allHeaders()).origin,origin,'Falta el origen de la tienda');
    assert.match(res.headers()['cache-control'],/no-store/);
    if(wrong){
      assert.equal(res.status(),401);
      await form.locator('[role=alert]').waitFor();
    }else{
      assert.equal(res.status(),200);
      assert.deepEqual(await res.json(),{signedIn:true});
      await form.waitFor({state:'hidden'});
      const cookies=await p.context().cookies();
      assert(cookies.some(c=>c.name==='__Secure-cpf-cuenta'&&c.path==='/api/invitado'&&c.httpOnly&&c.secure&&c.sameSite==='Strict'),'Falta la sesión HTTPS protegida');
      assert(!cookies.some(c=>c.name==='auth_token'||c.name==='auth_user'));
    }
    await inspect(p);
  };
  const choose=async(p,selection)=>{
    await button(p,'Pedido rápido').click();
    const family=button(p.locator('.browse'),'Protectores');
    const [res]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&
      r.request().method()==='POST'&&r.request().postDataJSON().familia==='Protectores'),family.click()]);
    const data=await res.json();
    assert.equal(data.browse.ranked,true);
    assert.equal(data.browse.caution,false);
    assert.equal(data.quick.caution,false);
    assert.deepEqual(data.quick.top.map(t=>t.sku),['PROTEC01','PROTEC02','PROTEC03','PROTEC06','PROTEC07']);
    await p.locator('[data-quick-section=top]').waitFor({state:'attached'});
    assert.doesNotMatch(await p.locator('body').textContent(),/ventas concentradas|probar pocas unidades/i);
    for(const {sku,cantidad} of selection){
      const field=p.locator('[data-quick-sku="'+sku+'"] input');
      await field.fill(String(cantidad));await field.press('Enter');
    }
    assert.deepEqual(await cart(p),selection);
  };
  const verifyOrder=async(customer,total,seller=1)=>{
    const [row]=await sql('SELECT id,cliente_id,vendedor_id,prospecto_id FROM pedido_preliminar WHERE cliente_id=? ORDER BY id DESC LIMIT 1',[customer]);
    assert(row&&row.id>0&&row.cliente_id===customer&&row.vendedor_id===seller&&row.prospecto_id===null);
    const detail=await sql('SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,precio_unitario precio FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY sku',[row.id]);
    assert.deepEqual(detail.map(r=>[r.sku,Number(r.cantidad),Math.round(Number(r.precio)*100)]),
      finalItems.map(r=>[r.sku,r.cantidad,r.unitCents]));
    assert.equal(detail.reduce((n,r)=>n+Number(r.cantidad),0),83);
    assert.equal(detail.reduce((n,r)=>n+Math.round(Number(r.precio)*100)*r.cantidad,0),20500);
    const technical=seller===901;
    const [buyer]=await sql('SELECT c.vendedor_id,a.id auth_id FROM clientes c JOIN clientes_auth a ON a.cliente_id=c.id WHERE c.id=?',[customer]);
    assert.equal(buyer.vendedor_id,seller);
    const receipts=await sql(`SELECT cliente_id,vendedor_id,auth_id,tecnico,CAST(contenido AS CHAR) contenido
      FROM carrito_recompra_acuses WHERE pedido_id=?`,[row.id]);
    assert.equal(receipts.length,1);
    const {contenido,...owner}=receipts[0];
    assert.deepEqual(owner,{cliente_id:customer,...buyer,tecnico:Number(technical)});
    assert.deepEqual(JSON.parse(contenido),{pedido:row.id,totalCentavos:20500,
      items:finalItems.map(({sku,cantidad,unitCents})=>({sku,cantidad,centavos:unitCents}))});
    const notices=await sql('SELECT destinatario,cliente_id,vendedor_id,auth_id,estado FROM carrito_cuenta_avisos WHERE pedido_id=? ORDER BY destinatario',[row.id]);
    assert.deepEqual(notices,['cliente',technical?'ventas':'vendedor'].map(destinatario=>({destinatario,cliente_id:customer,...buyer,estado:'pending'})));
    assert.deepEqual(await snapshot(),{...total,preliminares:total.preliminares+1,recompras:total.recompras+1,avisos:total.avisos+2});
    return row.id;
  };
  const confirmWeb=async(phone,customer,total,seller=1)=>{
    let saved=false;
    const confirm=origin+'/api/invitado/confirmar';
    await phone.route(confirm,async route=>{
      // Cinco cierres por la API con la misma sesión real. Se pierde la respuesta en el navegador.
      const replies=await Promise.all(Array.from({length:5},()=>route.fetch({maxRetries:0})));
      const status=replies.map(r=>r.status());
      assert.deepEqual(status,[200,200,200,200,200]);
      const bodies=await Promise.all(replies.map(r=>r.json()));
      assert.equal(new Set(bodies.map(b=>b.orderId)).size,1);
      assert.equal(bodies.filter(b=>b.repeated===false).length,1);
      assert.equal(bodies.filter(b=>b.repeated===true).length,4);
      trace('Cinco cierres web con sesión confirmaron el mismo preliminar una sola vez.');
      saved=true;return route.abort('failed');
    },{times:1});
    await button(phone,'Confirmar pedido').click();
    await button(phone,'Comprobar envío').waitFor();
    assert(saved);
    const id=await verifyOrder(customer,total,seller);
    await button(phone,'Comprobar envío').click();
    await phone.getByText('Pedido recibido · Nº '+id,{exact:true}).waitFor();
    assert.equal(await verifyOrder(customer,total,seller),id);
    assert.deepEqual(await cart(phone),[]);
    return id;
  };
  try{
    stage='cabecera y selección';
    const p=await makePage(390);
    const go=button(p,'Ingresar a mi cuenta'),active=button(p,'Mi cuenta · Sesión iniciada');
    await choose(p,items.slice(0,1));
    trace('Dispersión sin medir. Las dos vistas omiten las advertencias y mantienen los cinco SKU en el orden 3 + 2.');
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:860});
      await inspect(p);
      await go.click();await dialog(p).waitFor();
      await inspect(p);
      if(width===390)await capture(p,'40-ingreso-390');
      await p.keyboard.press('Escape');
      await dialog(p).waitFor({state:'hidden'});
    }
    stage='inicio correcto tras clave incorrecta';
    await go.click();
    await signIn(p,{wrong:true});
    assert.deepEqual(await cart(p),items.slice(0,1));
    assert.deepEqual(await snapshot(),before);
    await signIn(p);
    await active.waitFor();
    assert.equal(await button(p,'Confirmar pedido').count(),0);
    assert.deepEqual(await cart(p),items.slice(0,1));
    await capture(p,'41-cuenta-1280');
    await p.reload();
    await active.waitFor();
    assert.deepEqual(await cart(p),items.slice(0,1));
    const [budget]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/api/invitado/revisar'),button(p,'Revisar para confirmar').click()]);
    assert.equal(budget.status(),200);
    const quote=await budget.json();
    assert.deepEqual([quote.totalCents,quote.minimumCents],[1000,0]);
    await button(p,'Confirmar pedido').waitFor();
    assert(await button(p,'Confirmar pedido').isEnabled());
    assert.deepEqual(await snapshot(),before);
    stage='cierre de sesión';
    await button(p,'Volver a editar').click();
    await active.click();
    const [exit]=await Promise.all([response(p,'logout'),button(p,'Cerrar sesión').click()]);
    assert.equal(exit.status(),200);
    await go.waitFor();
    await p.reload();await go.waitFor();
    assert.deepEqual(await cart(p),items.slice(0,1));
    assert.deepEqual(await sql('SELECT cliente_id FROM carrito_sesion_165 WHERE cliente_id=38'),[]);
    await p.context().close();
    trace('Ingreso desde la cabecera en móvil y escritorio. Clave errónea rechazada. Se conserva la selección al ingresar y recargar. Recompra de USD 10 habilitada para revisión sin generar pedido. Salida persistente.');
    stage='ingreso desde la ficha';
    const phone=await makePage(390);
    await choose(phone,items);
    await button(phone,'Abrir carrito').click();
    await button(phone,'Comprar como invitado').click();
    const checkout=button(phone,'¿Ya sos cliente? Ingresá');
    await checkout.waitFor();
    await capture(phone,'42-ya-sos-cliente');
    await checkout.click();await dialog(phone).waitFor();
    await phone.keyboard.press('Escape');
    await dialog(phone).waitFor({state:'hidden'});
    stage='CUIT existente, datos de contacto distintos';
    await completar(phone,profile);
    await phone.locator('[name=addressConfirmed]').check();
    const endpoint=origin+'/api/invitado/seleccion';
    const [conflict]=await Promise.all([phone.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().action==='guestReview'),
      button(phone,'Revisar pedido').click()]);
    assert.equal(conflict.status(),403);
    assert.equal((await conflict.json()).code,'ACCOUNT');
    await phone.getByRole('alert').first().waitFor();
    assert(!(await phone.locator('body').innerText()).includes('titular@local.invalid'));
    assert.deepEqual(await snapshot(),before);
    assert.deepEqual(await cart(phone),items);
    await inspect(phone);
    await checkout.click();
    await signIn(phone,{preloaded:true});
    await button(phone,'Confirmar pedido').waitFor();
    await phone.locator('aside .total').filter({hasText:'USD 205,00'}).waitFor();
    assert.equal(await phone.locator('aside .row').count(),20);
    assert.deepEqual(await cart(phone),items);
    assert.deepEqual(await snapshot(),before);
    await capture(phone,'43-revision-cuenta');
    trace('CUIT coincidente. Sin alta duplicada ni pedido hasta autenticar y confirmar. Se retoman las 20 cantidades y el importe.');
    stage='confirmación web y recuperación del acuse';
    const id=await confirmWeb(phone,38,before);
    assert.deepEqual(await sql('SELECT email,razon_social,vendedor_id FROM clientes WHERE id=38'),
      [{email:'titular@local.invalid',razon_social:'Prueba habitual',vendedor_id:1}]);
    await capture(phone,'44-acuse-cuenta');
    stage='sesión vencida';
    const expiry=await sql('UPDATE carrito_sesion_165 SET vence=? WHERE cliente_id=38',[Date.now()-1000]);
    assert.equal(expiry.affectedRows,1);
    const [stale]=await Promise.all([response(phone,'status'),phone.reload()]);
    assert.equal(stale.status(),200);
    assert.deepEqual(await stale.json(),{signedIn:false});
    await button(phone,'Ingresar a mi cuenta').waitFor();
    assert.equal(await verifyOrder(38,before),id);
    await phone.context().close();
    trace('Web con respuesta perdida. Un solo preliminar de 20 SKU, 83 unidades y USD 205 para la cuenta original. Vendedor humano conservado, dos avisos en espera sin duplicados y sesión vencida reconocida.');
    stage='cuenta habitual desde una propuesta por WhatsApp';
    const helpers={origin,pool,sql,makePage,button,signIn,snapshot,verifyOrder,capture,inspect};
    const whatsapp=require('./cuenta-wa165.cjs');
    await whatsapp(helpers,{customer:37,credentials:second,seller:1,source:null,prospect:504,email:'cuenta37@local.invalid',phone:'1100000331'});
    stage='recompra web del ARM con entrega y conciliación';
    const reports=async()=>assert.deepEqual(await sql('SELECT excluir_informes FROM vendedores WHERE id=?',[digital.seller]),[{excluir_informes:0}]);
    await reports();
    const webId=await armScenario.run({...helpers,choose,items,confirmWeb},digital);
    stage='recompra por WhatsApp de la misma cuenta del ARM';
    const waId=await whatsapp(helpers,digital);
    assert.notEqual(webId,waId);
    assert.deepEqual(await sql('SELECT pedido_id FROM carrito_recompra_acuses WHERE cliente_id=? ORDER BY pedido_id',[digital.customer]),
      [{pedido_id:webId},{pedido_id:waId}]);
    assert.deepEqual(await snapshot(),{...before,prospectos:before.prospectos+1,oportunidades:before.oportunidades+1,
      preliminares:before.preliminares+4,
      recompras:before.recompras+4,avisos:before.avisos+8});
    assert.deepEqual(await firstReceipts(),originalReceipts);
    await reports();
    trace('1.6.7 · Indicador de informes en cero antes y después de las recompras web y WhatsApp. Cuatro preliminares y ocho avisos.');
    trace('Cuatro pedidos distintos. Dos recompras de la misma cuenta ARM, sin reasignación ni alta o captación duplicada. Acuses de primera compra intactos.');
    assert.deepEqual(violations,[]);
  }catch(e){
    const frames=(e.stack||'').split('\n').map(l=>l.match(/cuenta(?:-wa165|-arm166|165)\.cjs:\d+:\d+/)?.[0]).filter(Boolean);
    throw Error('Cuenta 1.6.6 · '+stage+' · '+e.name+' · '+frames.join(' '));
  }finally{await browser.close()}
};
