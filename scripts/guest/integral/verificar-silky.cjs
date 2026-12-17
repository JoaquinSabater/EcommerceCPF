'use strict';
// Catálogo de invitados. Ensayo sin dependencias externas ni pedidos nuevos.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {seed,foto}=require('./silky164.cjs');
const trace=msg=>console.log('PASS · Silky 1.6.7 · '+msg);
const collate=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
const byModel=(a,b)=>collate.compare(a.brand,b.brand)||collate.compare(a.model,b.model)||collate.compare(a.sku,b.sku);

module.exports=async({pool,origin})=>{
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const {counts,top,shared,soldOut,from,through}=await seed(pool);
  const orders=async()=>(await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n;
  const start=await orders();
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},serviceWorkers:'block'});
  const p=await ctx.newPage();
  const errors=[];
  p.on('pageerror',e=>errors.push(e.name));
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===origin)return r.continue();
    if(u.origin==='https://res.cloudinary.com'&&r.request().resourceType()==='image')
      return r.fulfill({contentType:'image/svg+xml',body:foto(u.pathname)});
    errors.push('salida externa');return r.abort();
  });
  p.setDefaultTimeout(10000);
  const button=name=>p.getByRole('button',{name,exact:true});
  const search=p.getByRole('searchbox',{name:'Buscar artículos'});
  const brand=p.getByRole('combobox',{name:'Marca',exact:true});
  const model=p.getByRole('combobox',{name:'Modelo',exact:true});
  const groups=p.locator('button[data-quick-design]');
  const rows=p.locator('[data-quick-sku]');
  const codes=()=>rows.evaluateAll(list=>list.map(e=>e.dataset.quickSku));
  const cart=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items||[]);
  const capture=async(name,all=false)=>{
    await p.evaluate(async()=>{window.scrollTo(0,0);await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    await p.screenshot({path:path.join(__dirname,'../whatsapp/'+name+'.png'),fullPage:all,animations:'disabled'});
  };
  const check=async(action,total)=>{
    const resp=p.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&r.request().method()==='POST');
    await action();
    const r=await resp;
    assert.equal(r.status(),200);
    const page=await r.json();
    assert.equal(page.browse.total,total);
    assert(!/"(unidades|centavos|units|amount|continuidad|cobertura|dispersion|verificado|item_id|sales|synonyms)"/i.test(JSON.stringify(page)));
    await p.locator('[data-browse-total="'+total+'"]').waitFor();
    return page;
  };
  const find=(suffix,total)=>check(()=>search.fill('funda silky'+suffix),total);
  const width=async w=>{
    await p.setViewportSize({width:w,height:w>900?920:850});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('[data-quick-sku],[data-quick-design]')].every(e=>e.scrollWidth<=e.clientWidth+1)),'Desborde a '+w);
  };
  try{
    await p.goto(origin+'/invitado');
    await p.locator('[data-browse-total]').waitFor();
    await button('Pedido rápido').click();
    const all=await find('',282);
    const meta=all.browse;
    assert(meta.ranked);
    assert.deepEqual([meta.from,meta.through],[from,through]);
    trace('Corte del ARM verificado en hora argentina del '+from+' al '+through+' inclusive.');
    assert.equal(meta.designs.length,10);
    assert.deepEqual(meta.designs.map(d=>d.count).sort((a,b)=>a-b),Object.values(counts).sort((a,b)=>a-b));
    assert.deepEqual(all.products.slice(0,5).map(p=>p.sku),top);
    assert.deepEqual(meta.best.map(p=>p.sku),top);
    const displayName=d=>d.title.replace(/^Protector Diseño [0-9]+ - /,'');
    const alphabetical=[...meta.designs].sort((a,b)=>collate.compare(a.category,b.category)||
      collate.compare(displayName(a),displayName(b)));
    assert.deepEqual(await groups.evaluateAll(nodes=>nodes.map(e=>e.dataset.quickDesign)),alphabetical.map(d=>d.key));
    const selected=p.locator('[data-quick-sku="'+top[0]+'"] input');
    assert.equal(await groups.count(),10);
    assert.equal(await rows.count(),0);
    assert.deepEqual(meta.brands,['Apple','Motorola','Samsung','Xiaomi']);
    assert(meta.models.includes('A20')&&meta.models.includes('A30')&&!meta.models.includes('A20/A30'));
    for(const w of [320,360,390,1280]){
      await width(w);
      if(w===390||w===1280)await capture('30-silky-'+w,true);
    }
    trace('282 variantes y diez diseños desde la primera respuesta. Pantallas de 320, 360, 390 y 1280 px.');
    const seen=new Set();
    for(const d of meta.designs){
      const toggle=p.locator('button[data-quick-design="'+d.key+'"]');
      const opened=await check(()=>toggle.click(),282);
      await p.locator('[data-quick-sku]').first().waitFor();
      const ids=await codes();
      assert.equal(ids.length,d.count);
      assert.deepEqual(ids,opened.products.map(p=>p.sku));
      assert(opened.products.every(p=>p.designKey===d.key));
      assert.equal(opened.next,null);
      assert.deepEqual(ids,[...opened.products].sort(byModel).map(p=>p.sku));
      assert.deepEqual(opened.browse.best.map(p=>p.sku),top);
      if(d===meta.designs[0]){
        assert.equal(ids.length,100);
        assert.notDeepEqual(ids.slice(0,5),top);
        await width(390);
        await capture('31-silky-modelos');
        await selected.fill('2');await selected.press('Enter');
        assert.deepEqual(await cart(),[{sku:top[0],cantidad:2}]);
      }
      for(const sku of ids){assert(!seen.has(sku)&&sku!==soldOut);seen.add(sku)}
    }
    assert.equal(seen.size,282);
    trace('Diez grupos desplegados, 282 códigos únicos. Líder agotado excluido. Orden natural de modelos y cinco sugerencias separadas, tres por unidades y dos por facturación.');
    await check(()=>brand.selectOption('Samsung'),171);
    await check(()=>model.selectOption('A20'),2);
    assert.deepEqual((await codes()).sort(),shared);
    await check(()=>model.selectOption('A30'),2);
    assert.deepEqual((await codes()).sort(),shared);
    await width(320);
    await rows.last().scrollIntoViewIfNeeded();
    await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    assert(await p.evaluate(()=>[...document.querySelectorAll('[data-quick-sku]')].at(-1).getBoundingClientRect().bottom<=
      document.querySelector('.fixedCart').getBoundingClientRect().top),'La barra de compra cubre el último modelo');
    await p.setViewportSize({width:390,height:1120});
    await capture('32-silky-filtros',true);
    await check(()=>button('Limpiar marca y modelo').click(),282);
    for(const suffix of [' A20',' A30',' A20/A30']){
      await find(suffix,2);
      assert.deepEqual((await codes()).sort(),shared);
      if(suffix===' A20')await capture('33-silky-a20',true);
    }
    await find(' A20s',2);
    assert((await codes()).every(s=>!shared.includes(s)));
    await find(' S25',2);
    assert(!(await rows.allTextContents()).some(x=>x.includes('ULTRA')));
    await find(' S25 Ultra',10);
    assert((await rows.allTextContents()).every(x=>x.includes('ULTRA')));
    trace('Filtro Samsung y modelos A20, A30. Ambas escrituras y la consulta completa devuelven los dos SKU compartidos. A20s, S25 y S25 Ultra separados.');
    await find('',282);
    await button('Ver productos').click();
    const cards=p.locator('.gridCards article');
    await cards.first().waitFor();
    const listed=new Set();
    for(let page=1;page<=12;page++){
      if(page!==1)await check(()=>button('Ver más productos').click(),282);
      await cards.nth(Math.min(page*24,282)-1).waitFor();
      for(const s of await cards.locator('.sku').allTextContents())listed.add(s.split(' ')[0]);
    }
    assert.deepEqual(listed,seen);
    assert.equal(await button('Ver más productos').count(),0);
    await button('Pedido rápido').click();
    await check(()=>p.locator('button[data-quick-design="'+meta.designs[0].key+'"]').click(),282);
    assert.equal(await selected.inputValue(),'2');
    assert.deepEqual(await cart(),[{sku:top[0],cantidad:2}]);
    trace('Las doce páginas de fichas corresponden al mismo surtido. Carrito y cantidades conservados al filtrar y cambiar de vista.');
    await pool.query("UPDATE carrito_invitado_ranking_arm SET verificado=0 WHERE sku LIKE 'SILKY%'");
    const unranked=await find(' A20',2);
    assert.equal(unranked.browse.ranked,false);
    assert.deepEqual(unranked.browse.best,[]);
    assert.equal(await p.locator('[data-quick-section=top]').count(),0);
    assert.deepEqual((await codes()).sort(),shared);
    assert.equal(await orders(),start);
    assert.deepEqual(errors,[]);
    trace('Sin ranking válido se mantienen las coincidencias. Sin datos comerciales de ventas en la respuesta, sin envíos ni pedidos nuevos.');
  }catch(e){
    console.error('Error en Silky',String(e.stack||e).slice(0,1000));
    await capture('silky-error').catch(()=>{});
    throw e;
  }finally{await browser.close()}
};
