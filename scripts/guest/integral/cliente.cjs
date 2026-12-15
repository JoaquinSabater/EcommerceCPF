'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {probar}=require('./mercaderia.cjs');
module.exports=async ({origin,account,password,pool})=>{
  const {a,b,price}=await probar(pool);
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,
    args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  let stage='apertura',visits=0;
  const ctx=await browser.newContext({viewport:{width:390,height:844},ignoreHTTPSErrors:true,serviceWorkers:'block'});
  const p=await ctx.newPage();
  const foreign=[],errors=[];
  await ctx.route('**/*',route=>{
    if(new URL(route.request().url()).origin!==origin){foreign.push('bloqueado');return route.abort()}
    return route.continue();
  });
  p.on('pageerror',()=>errors.push('página'));
  p.setDefaultTimeout(13500);
  const count=async()=>Number((await pool.query('SELECT COUNT(*) AS n FROM pedido_preliminar'))[0][0].n);
  const btn=(name,el=p)=>el.getByRole('button',{name,exact:true});
  const entry=async(route)=>{
    await p.goto(origin+route);
    await p.waitForURL('**/invitado');
    await p.getByText(price.size+' productos',{exact:true}).waitFor({timeout:45000});
    assert.equal(await count(),0);
    assert.equal(await p.locator('input[type=password]').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  };
  const go=async(id)=>{
    await p.locator('input[type=text]').first().fill(id);
    await p.locator('input[type=password]').first().fill(password);
    await btn('Entrar').click();
  };
  const step=async(sku,qty)=>{
    const row=p.locator('article').filter({hasText:sku});
    await btn('Agregar',row).click();
    await row.locator('input').fill(String(qty));
    await row.locator('input').press('Enter');
  };
  const shot=async s=>p.screenshot({path:path.join(__dirname,s+'.png')});
  try{
    p.on('response',res=>{if(res.url().includes('/api/invitado/productos'))visits++});
    await entry('/public');
    await entry('/public/carrito');
    console.log('PASS · Ambas entradas sin sesión, con piloto de propuestas de WhatsApp desactivado.');
    stage='catálogo';
    await p.getByRole('searchbox').fill('A17 Silky');
    await step(a,200);await step(b,100);
    await btn('Abrir carrito').click();
    const panel=p.locator('aside');
    await panel.getByText('USD 245,00').waitFor();
    for(const monto of ['USD 0,75 c/u','USD 0,95 c/u']) await panel.getByText(monto,{exact:true}).waitFor();
    await shot('01-seleccion');
    const field=panel.locator('input').first();
    for(const wrong of ['1,5','-10','10000']) {
      await field.fill(wrong);await field.press('Enter');
      await panel.getByText(/Usá números enteros/).waitFor();
      assert.equal(await field.inputValue(),'200');
      await panel.getByText('USD 245,00').waitFor();
    }
    console.log('PASS · Los valores inválidos conservaron cantidad y subtotal.');
    await btn('Revisar para confirmar').click();
    await p.waitForURL('**/?desde=invitado');
    await p.getByText(/Pedí el alta por WhatsApp/).waitFor();
    stage='inactivo';
    await go('00000000039');
    await p.getByText('Cuenta no habilitada',{exact:true}).waitFor();
    assert.equal(await count(),0);
    await p.getByRole('link',{name:'Volver a mi carrito'}).click();
    await p.getByText(price.size+' productos',{exact:true}).waitFor({timeout:45000});
    await btn('Abrir carrito').click();
    await panel.getByText('USD 245,00').waitFor();
    await btn('Revisar para confirmar').click();await p.waitForURL('**/?desde=invitado');
    console.log('PASS · Visitante sin cuenta eligió dos fundas A17. La cuenta inhabilitada no pudo confirmar. Selección y subtotal conservados.');
    stage='login';
    await go(account);
    await p.waitForURL('**/invitado?revisar=1');
    await btn('Confirmar pedido').waitFor({timeout:35000});
    assert.equal(await count(),0);
    await panel.getByText('USD 245,00').waitFor();await shot('02-revision');
    stage='revocación';
    await pool.query('UPDATE carrito_invitado_habilitacion SET alta_verificada=0 WHERE cliente_id=37');
    await btn('Confirmar pedido').click();
    await p.getByRole('alert').filter({hasText:'habilitada'}).waitFor();
    assert.equal(await count(),0);
    await pool.query('UPDATE carrito_invitado_habilitacion SET alta_verificada=1 WHERE cliente_id=37');
    await btn('Revisar para confirmar').click();await btn('Confirmar pedido').waitFor();
    stage='precio';
    await pool.execute('UPDATE articulos SET precio_venta=0.85 WHERE codigo_interno=?',[a]);
    await btn('Confirmar pedido').click();
    await p.getByRole('alert').filter({hasText:'Cambió el precio'}).waitFor();
    assert.equal(await count(),0);
    await pool.execute('UPDATE articulos SET precio_venta=0.75 WHERE codigo_interno=?',[a]);
    await p.reload();
    await btn('Confirmar pedido').waitFor({timeout:35000});
    await panel.getByText('USD 245,00').waitFor();
    console.log('PASS · Login y revisión sin pedido. Alta revocada y diferencia de precio después de revisar impidieron el envío.');
    stage='recuperación con catálogo parcial';
    // Pérdida antes de llegar al servidor. Al refrescar, simulamos una página de catálogo incompleta.
    await p.route('**/api/invitado/confirmar',r=>r.abort('failed'),{times:1});
    await btn('Confirmar pedido').click();
    await btn('Comprobar envío').waitFor();
    await p.route('**/api/invitado/productos',async r=>{
      const res=await r.fetch({maxRetries:0});
      const data=await res.json();
      return r.fulfill({response:res,json:{...data,products:data.products.filter(it=>it.sku!==a)}});
    },{times:1});
    await p.goto(origin+'/invitado');
    await p.getByText('3 productos',{exact:true}).waitFor();
    await btn('Verificar envío anterior').click();
    await btn('Confirmar pedido').waitFor();
    await panel.getByText('USD 245,00').waitFor();
    assert.equal(await count(),0);
    console.log('PASS · La selección se pudo volver a revisar aun con catálogo incompleto. Sin envío automático.');
    stage='confirmación';
    // Simular respuesta perdida después de guardar el pedido y validar la recuperación.
    let saved=false;
    await p.route('**/api/invitado/confirmar',async r=>{
      const res=await r.fetch({maxRetries:0});
      if(res.status()===200&&!saved){saved=true;return r.abort('failed')}
      return r.fulfill({response:res});
    });
    await btn('Confirmar pedido').click();
    await btn('Comprobar envío').waitFor();assert(saved);assert.equal(await count(),1);
    await btn('Comprobar envío').click();await p.getByText(/Pedido recibido/).waitFor();
    assert.equal(await count(),1);assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpf.invitado.v1')),null);
    await shot('03-recuperacion');
    assert.equal(foreign.length,0);assert.equal(errors.length,0);
    console.log('PASS · Respuesta perdida después de guardar y reintento sin duplicar. Chrome con Next, sesión, catálogo y MySQL reales de laboratorio. Lecturas paginadas',visits);
  }catch(err){
    console.error('Fallo en etapa',stage, 'ruta',new URL(p.url()).pathname,'errores página',errors.length,'lecturas',visits,'código',err.name);
    throw Error('Ensayo incompleto. Etapa '+stage+' · '+(err.stack||'').split('\n').filter(t=>t.includes('cliente.cjs:')).slice(-2).join(' ').slice(-132));
  }finally{await ctx.close();await browser.close()}
};
