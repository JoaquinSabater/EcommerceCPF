'use strict';
// Solo desde servidor.cjs en la tienda desechable. Ningún pedido ni envío.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const {seed}=require('./silky1612.cjs');
const {foto}=require('./silky164.cjs');
const trace=message=>console.log('PASS · Pedido rápido 1.6.12 · '+message);

module.exports=async({pool,origin})=>{
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const {silky,large,brands}=await seed(pool);
  const orders=async()=>Number((await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n);
  const start=await orders();
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  const dir=process.env.SILKY_1612_CAPTURE;
  try{
    if(dir)assert(path.isAbsolute(dir)&&!path.resolve(dir).startsWith(path.resolve(__dirname,'../../..')+path.sep));
    trace((process.env.SILKY_1612_HTML?'Copia local':'Datos sintéticos')+' · 99 SKU · exploración V164 '+process.env.GUEST_BROWSE_V164+'.');
    for(const width of [390,1280]){
      const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:width===390?844:980},serviceWorkers:'block'});
      const page=await ctx.newPage();
      const errors=[];
      page.on('pageerror',e=>errors.push(e.name));
      await ctx.route('**/*',route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin===origin&&!/\/(?:confirmar|revisar)$/.test(url.pathname))return route.continue();
        if(url.origin==='https://res.cloudinary.com'&&request.resourceType()==='image')
          return route.fulfill({contentType:'image/svg+xml',body:foto(url.pathname)});
        errors.push('Solicitud ajena al catálogo');return route.abort();
      });
      page.setDefaultTimeout(15000);
      const button=name=>page.getByRole('button',{name,exact:true});
      const search=page.getByRole('searchbox',{name:'Buscar artículos'});
      const groups=page.locator('button[data-quick-design]');
      const group=title=>groups.filter({hasText:title});
      const rows=page.locator('[data-quick-sku]');
      const brand=name=>page.locator('[data-quick-brand="'+name+'"]');
      const cart=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items||[]);
      const lines=[0,49,98].map((i,j)=>({sku:silky[i].sku,cantidad:j+1}));
      const input=sku=>page.locator('[data-quick-sku="'+sku+'"] input');
      const verifyBasket=async()=>{
        assert.deepEqual(await cart(),lines);
        for(const {sku,cantidad} of lines)assert.equal(await input(sku).inputValue(),String(cantidad));
      };
      const checkWidth=async()=>{
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
          [...document.querySelectorAll('[data-quick-sku],[data-quick-design],[data-quick-brand],[data-quick-number]')]
            .every(e=>e.scrollWidth<=e.clientWidth+1)),'Desborde a '+page.viewportSize().width+' px');
      };
      const verify=async expected=>{
        await rows.nth(expected.length-1).waitFor();
        const found=await rows.evaluateAll(nodes=>nodes.map(el=>{
          const n=el.querySelector('[data-quick-number]');
          return {sku:el.dataset.quickSku,number:n?.dataset.quickNumber,label:n?.innerText,
            text:el.innerText,visible:!!n?.getClientRects().length};
        }));
        assert.equal(found.length,expected.length);
        for(const [i,p] of expected.entries()){
          const r=found[i];
          assert(r.sku===p.sku&&r.text.includes(p.sku)&&r.text.includes(p.brand+' '+p.model),'Identidad u orden en fila '+(i+1));
          assert(r.visible&&r.label===String(i+1)&&r.number===r.label,'Numeración en fila '+(i+1));
          assert(r.text.includes('USD '+(p.cents/100).toFixed(2).replace('.',',')),'Precio en fila '+(i+1));
        }
        assert.equal(await page.getByRole('button',{name:/^Ver más (modelos|productos)$/}).count(),0);
        await checkWidth();
      };
      const capture=async name=>{
        if(dir)await page.screenshot({path:path.join(dir,'silky-1612-'+name+'-'+width+'.png'),animations:'disabled'});
      };
      let step='inicio';
      try{
        await page.goto(origin+'/invitado');
        await page.locator('.gridCards article').first().waitFor();
        await button('Pedido rápido').click();
        step='búsqueda directa';
        await search.fill('Silky 2.0');
        await verify(silky);
        assert.equal(await groups.count(),1);
        assert.equal(await group('Silky 2.0').getAttribute('aria-expanded'),'true');
        assert.equal(await brand('').getAttribute('aria-pressed'),'true');
        assert.deepEqual(await page.locator('[data-quick-brand]').evaluateAll(list=>list.map(e=>e.dataset.quickBrand)),['',...brands]);
        if(width===390){
          await page.setViewportSize({width:320,height:800});await checkWidth();
          await page.setViewportSize({width,height:844});
        }
        await group('Silky 2.0').evaluate(e=>window.scrollTo(0,scrollY+e.getBoundingClientRect().top-96));
        await capture('listado');
        trace(width+' px · «Silky 2.0» abre los 99 SKU, orden, precios y numeración 1 a 99 cotejados.');
        step='edición y marcas';
        for(const {sku,cantidad} of lines){
          await input(sku).fill(String(cantidad));
          await input(sku).press('Enter');
        }
        await verifyBasket();
        for(const name of [...brands,'']){
          await brand(name).click();
          assert.equal(await brand(name).getAttribute('aria-pressed'),'true');
          await verify(name?silky.filter(p=>p.brand===name):silky);
          assert.deepEqual(await cart(),lines);
        }
        await verifyBasket();
        trace(width+' px · Huawei 1, Motorola 30, Samsung 37, Xiaomi 31 y Todas 99. Se conservaron cantidades de filas 1, 50 y 99.');
        step='búsqueda amplia';
        await search.fill('funda silicona');
        await groups.nth(18).waitFor();
        assert.equal(await groups.count(),19);
        assert.equal(await rows.count(),0);
        await group('Silky 2.0').click();
        await verify(silky);await verifyBasket();
        step='límite de 120';
        await group('Línea extensa').click();
        await verify(large);
        assert.deepEqual(await cart(),lines);
        trace(width+' px · «funda silicona» con 19 diseños. Silky muestra los mismos 99 y el otro diseño carga sus 121 sin intervención.');
        step='conservación entre vistas';
        await button('Ver productos').click();
        await page.locator('.gridCards article').first().waitFor();
        assert.deepEqual(await cart(),lines);
        await button('Pedido rápido').click();
        await search.fill('Silky 2.0');
        await verify(silky);await verifyBasket();
        step='modelo compartido';
        const shared=silky.find(p=>p.model==='A20/A30');
        const basket=lines.filter(line=>line.sku!==shared.sku);
        for(const model of ['A20','A30','A20/A30']){
          const q='Silky 2.0 '+model;
          const response=page.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&
            r.request().method()==='POST'&&r.request().postDataJSON().q===q);
          await search.fill(q);
          assert.equal((await response).status(),200);
          await verify([shared]);
          if(model==='A20'){
            await input(shared.sku).fill('4');
            await input(shared.sku).press('Enter');
          }
          assert.equal(await input(shared.sku).inputValue(),'4');
          const items=await cart();
          assert.deepEqual(items.filter(l=>l.sku===shared.sku),[{sku:shared.sku,cantidad:4}]);
          assert.deepEqual(items.filter(l=>l.sku!==shared.sku),basket);
        }
        trace(width+' px · A20, A30 y A20/A30 muestran un solo SKU y mantienen sus cuatro unidades.');
        step='búsqueda por marca escrita';
        for(const name of brands){
          await search.fill('Silky 2.0 '+name);
          await verify(silky.filter(p=>p.brand===name));
        }
        step='selección de todas las variantes';
        await search.fill('Silky 2.0');
        await verify(silky);
        for(const p of silky){
          await input(p.sku).fill('2');
          await input(p.sku).press('Enter');
        }
        const selected=await cart();
        assert.equal(selected.length,99);
        assert.deepEqual(new Map(selected.map(p=>[p.sku,p.cantidad])),new Map(silky.map(p=>[p.sku,2])));
        const total=silky.reduce((sum,p)=>sum+2*p.cents,0);
        const money='USD '+(total/100).toFixed(2).replace('.',',');
        const summary=width<900?page.locator('.fixedCart'):page.locator('aside');
        assert((await summary.innerText()).includes('198 unidades'));
        assert((await summary.innerText()).includes(money));
        await brand('Samsung').click();
        await verify(silky.filter(p=>p.brand==='Samsung'));
        await brand('').click();
        await verify(silky);
        assert.deepEqual(await cart(),selected);
        await group('Silky 2.0').evaluate(e=>window.scrollTo(0,scrollY+e.getBoundingClientRect().top-84));
        await capture('pedido');
        trace(width+' px · Búsqueda por nombre y marca. Dos unidades de cada uno de los 99 SKU, 198 unidades, '+money+'.');
        step='stock simulado con una variante menos';
        const removed=silky.find(p=>p.brand==='Samsung'&&p.model!=='A20/A30');
        const rest=silky.filter(p=>p!==removed);
        await pool.execute('UPDATE ensayo_stock SET fisico=comprometido WHERE sku=?',[removed.sku]);
        try{
          await search.fill('Silky 2.0 Samsung');
          await page.locator('[data-browse-total="36"]').waitFor();
          await verify(rest.filter(p=>p.brand==='Samsung'));
          await search.fill('Silky 2.0');
          await page.locator('[data-browse-total="98"]').waitFor();
          await verify(rest);
          assert.equal(await page.locator('h2[data-quick-category][data-design-count="1"]').count(),1);
          assert.deepEqual(await cart(),selected);
          trace(width+' px · Stock simulado con un Samsung agotado. 36 Samsung, 98 SKU y un diseño. Selección conservada para revisión.');
        }finally{
          await pool.execute('UPDATE ensayo_stock SET fisico=102 WHERE sku=?',[removed.sku]);
        }
        assert.deepEqual(errors,[]);
      }catch(err){
        console.error('Falló 1.6.12 · '+width+' px · '+step+' · '+await groups.count()+' diseños · '+await rows.count()+' filas');
        await capture('error').catch(()=>{});
        throw err;
      }finally{await ctx.close()}
    }
    assert.equal(await orders(),start);
    trace('Selección íntegra al cambiar de vista. Sin pedidos nuevos ni solicitudes externas.');
  }finally{await browser.close()}
};
