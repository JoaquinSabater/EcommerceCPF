'use strict';
// Prueba en el navegador, con el banco desechable y las fotos de ensayo.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {seed,foto}=require('./silicona167.cjs');
const trace=msg=>console.log('PASS · Silicona 1.6.7 · '+msg);
// Orden de Pedido rápido desde 1.6.13. Subcategorías diseño, lisos y silicona, luego nombre.
const names=['Funda Energy Color','Macaron','MagSafe Paris','Bubble Case','Glow Case','MagSafe Plus',
  'Card Holder','Curvy','Rainbow Slider','Silky 1.8 con frases','Silky 2.0','Silky 2.5 con frases y dibujos',
  'Silky Fantasy','Silky FE','Silky Line','Silky Sling','Slider Silicon','Soft Cam','Urban Case'];
const counts=[24,11,20,5,12,30,1,6,1,23,100,10,1,5,18,6,4,3,4];
const fold=s=>s.toLocaleLowerCase('es').replace(/\s+/g,' ').trim();
const collate=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
const byModel=(a,b)=>collate.compare(a.brand,b.brand)||collate.compare(a.model,b.model)||collate.compare(a.sku,b.sku);

module.exports=async({pool,origin})=>{
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const {expected,shared,top,from,through}=await seed(pool);
  const orders=async()=>(await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n;
  const start=await orders();
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},serviceWorkers:'block'});
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.name));
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===origin)return r.continue();
    if(u.origin==='https://res.cloudinary.com'&&r.request().resourceType()==='image')
      return r.fulfill({contentType:'image/svg+xml',body:foto(u.pathname)});
    errors.push('salida externa');return r.abort();
  });
  p.setDefaultTimeout(12000);
  const button=name=>p.getByRole('button',{name,exact:true});
  const field=name=>p.getByRole('combobox',{name,exact:true});
  const groups=p.locator('button[data-quick-design]');
  const rows=p.locator('[data-quick-sku]');
  const sharedInput=p.locator('[data-quick-sku="'+shared+'"] input');
  const total=n=>p.locator('[data-browse-total="'+n+'"]').waitFor();
  const cart=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items||[]);
  const keep=async()=>assert.deepEqual(await cart(),[{sku:shared,cantidad:3}]);
  const capture=async(name,fullPage=false)=>{
    await p.evaluate(async()=>{window.scrollTo(0,0);await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    await p.screenshot({path:path.join(__dirname,'../whatsapp/'+name+'.png'),fullPage,animations:'disabled'});
  };
  const width=async w=>{
    await p.setViewportSize({width:w,height:w>=900?960:850});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('[data-quick-sku],[data-quick-design]')].every(e=>e.scrollWidth<=e.clientWidth+1)),'Desborde a '+w);
  };
  const change=async(action,n)=>{
    const reply=p.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&r.request().method()==='POST');
    await action();
    const r=await reply;
    assert.equal(r.status(),200);
    const page=await r.json();
    assert(!/"(unidades|centavos|units|amount|continuidad|cobertura|dispersion|verificado|item_id|sales|synonyms)"/i.test(JSON.stringify(page)));
    await total(n??page.browse.total);
    return page;
  };
  let step='inicio';
  try{
    await p.goto(origin+'/invitado');
    await p.locator('[data-browse-total]').waitFor();
    await button('Pedido rápido').click();
    step='consulta';
    const all=await change(()=>p.getByRole('searchbox',{name:'Buscar artículos'}).fill('funda silicona'),284);
    const meta=all.browse;
    assert.equal(meta.total,284);
    assert.equal(meta.designs.length,19);
    assert.equal(meta.designs.filter(d=>d.category==='Protectores silicona').length,13);
    assert.equal(await groups.count(),19);
    assert.equal(await rows.count(),0);
    assert.equal(await button('Ver más productos').count(),0);
    const visible=await groups.evaluateAll(buttons=>buttons.map(el=>({key:el.dataset.quickDesign,text:el.innerText})));
    const ordered=visible.map(v=>meta.designs.find(d=>d.key===v.key));
    assert.deepEqual(ordered.map(d=>fold(d.title.replace(/^Protector Diseño [0-9]+ - /,''))),names.map(fold));
    assert.deepEqual(ordered.map(d=>d.count),counts);
    assert(visible.every((v,i)=>fold(v.text).includes(fold(names[i]))));
    assert.equal(await groups.locator('img').count(),19);
    const indexes=await field('Diseño').locator('option').evaluateAll(list=>list.map(o=>o.value).filter(Boolean));
    assert.deepEqual(indexes,ordered.map(d=>d.key));
    trace('«funda silicona». Desde el inicio se ven 19 diseños y el total de 284 variantes. La categoría específica reúne 13 diseños.');
    step='fotos y pantallas';
    // Activar las miniaturas de carga diferida antes de guardar el listado completo.
    for(let i=0;i<19;i++)await groups.nth(i).scrollIntoViewIfNeeded();
    await groups.locator('img').evaluateAll(list=>Promise.all(list.map(img=>img.decode())));
    for(const w of [320,360,390,1280]){
      await width(w);
      if(w===390||w===1280)await capture((w===390?'50':'51')+'-silicona-'+w,true);
    }
    step='ventas';
    assert.deepEqual([meta.from,meta.through],[from,through]);
    assert.deepEqual(meta.best.map(item=>item.sku),top);
    const section=p.locator('[data-quick-section=top]');
    assert.equal(await section.count(),1);
    const summary=section.locator('xpath=ancestor::details[1]/summary');
    if(!await section.isVisible())await summary.click();
    await section.waitFor();
    assert.deepEqual(await section.locator('[data-suggestion-sku]').evaluateAll(nodes=>nodes.map(el=>el.dataset.suggestionSku)),top);
    await capture('52-silicona-ventas');
    if(await summary.count())await summary.click();
    trace('Miniaturas y controles a 320, 360, 390 y 1280 px. Cinco sugerencias separadas, tres por unidades y dos por facturación, del '+from+' al '+through+'.');
    const seen=new Set();
    let samsung=0;
    for(const [i,d] of ordered.entries()){
      step='diseño '+names[i];
      const opened=await change(()=>groups.nth(i).click(),284);
      await rows.nth(d.count-1).waitFor();
      const codes=await rows.evaluateAll(list=>list.map(e=>e.dataset.quickSku));
      assert.equal(codes.length,d.count);
      assert.deepEqual(codes,[...opened.products].sort(byModel).map(item=>item.sku));
      assert(opened.products.every(item=>item.designKey===d.key));
      assert.equal(opened.next,null);
      samsung+=opened.products.filter(item=>item.brand==='Samsung').length;
      for(const code of codes){assert(!seen.has(code));seen.add(code)}
      if(names[i]==='Silky 2.0'){
        await sharedInput.fill('3');await sharedInput.press('Enter');
        await keep();
        await width(390);
        await change(()=>groups.nth(i).click(),284);
        assert.equal(await rows.count(),0);
        await keep();
        await change(()=>groups.nth(i).click(),284);
        assert.equal(await sharedInput.inputValue(),'3');
      }
    }
    assert.deepEqual(seen,expected);
    trace('Se abrieron los 19 diseños. 284 códigos únicos en orden natural de marca y modelo, sin repetir el compartido. Al contraer y reabrir se conservaron las cantidades.');
    step='filtro de diseño';
    const silky=ordered[names.indexOf('Silky 2.0')];
    await change(()=>field('Diseño').selectOption(silky.key),100);
    await rows.nth(99).waitFor();
    assert.equal(await groups.count(),1);
    assert.equal(await rows.count(),100);
    assert.equal(await sharedInput.inputValue(),'3');
    await keep();
    await capture('53-silicona-modelos');
    await change(()=>field('Diseño').selectOption(''),284);
    assert.equal(await groups.count(),19);
    step='marca y modelo';
    await change(()=>field('Marca').selectOption('Samsung'),samsung);
    for(const device of ['A20','A30']){
      await change(()=>field('Modelo').selectOption(device),1);
      assert.equal(await rows.count(),1);
      assert.equal(await sharedInput.inputValue(),'3');
      await keep();
    }
    await capture('54-silicona-compartido');
    step='alternar vistas';
    await button('Ver productos').click();
    const cards=p.locator('.gridCards article');
    await cards.first().waitFor();
    assert.equal(await cards.count(),1);
    assert((await cards.first().textContent()).includes(shared));
    await keep();
    await button('Pedido rápido').click();
    assert.equal(await sharedInput.inputValue(),'3');
    await keep();
    await change(()=>field('Marca').selectOption(''),284);
    assert.equal(await groups.count(),19);
    step='categoría';
    const family=await change(()=>p.getByRole('button',{name:/^Protectores silicona$/i}).click(),182);
    assert.equal(family.browse.designs.length,13);
    assert.equal(await groups.count(),13);
    await keep();
    step='selector y fotos sincronizados';
    const strip=p.locator('[aria-label="Filtrar por diseño"]');
    const photos=p.locator('details').filter({has:strip});
    await photos.locator('summary').click();
    const thumb=strip.getByRole('button',{name:/Silky 2[.]0$/i});
    await change(()=>thumb.click(),100);
    assert.equal(await field('Diseño').inputValue(),silky.key);
    assert.equal(await thumb.getAttribute('aria-pressed'),'true');
    await change(()=>field('Diseño').selectOption(''),182);
    assert.equal(await thumb.getAttribute('aria-pressed'),'false');
    assert.equal(await groups.count(),13);
    await keep();
    assert.equal(await orders(),start);
    assert.deepEqual(errors,[]);
    trace('Filtro Silky 2.0 con 100 variantes. Samsung A20 y A30 recuperan el mismo SKU con 3 unidades incluso al cambiar de vista. Categoría exacta con 13 diseños y 182 códigos. Sin pedidos.');
  }catch(e){
    console.error('Error en Silicona 1.6.7 · '+step,String(e.stack||e).slice(0,1000));
    await capture('silicona-error').catch(()=>{});
    throw e;
  }finally{await browser.close()}
};
