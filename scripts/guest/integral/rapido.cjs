'use strict';
// 1.6.0 · Solo tienda desechable. Misma selección y precios que el enlace simulado.
const assert=require('node:assert/strict');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const {ficha}=require('../erp/lista.test.cjs');
const {publicar}=require('../erp/lista.cjs');
const expected=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const trace=message=>console.log('PASS · Pedido rápido · '+message);
async function offline(pool){
  assert.equal(process.env.GUEST_QUICK_V160,'1');
  assert.equal(process.env.NEXT_PUBLIC_GUEST_QUICK_V160,'1');
  const [[srv]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(srv.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  assert(['OFF','DISABLED'].includes(srv.eventos));
}

async function seed(pool){
  await offline(pool);
  // Los totales agregados son inventados. Ningún pedido participa de este cálculo.
  await pool.query('CREATE TABLE carrito_invitado_ranking_arm (sku VARCHAR(30) PRIMARY KEY, desde DATE, hasta DATE, unidades INT, centavos BIGINT, continuidad TINYINT, dispersion TINYINT, cobertura TINYINT, verificado TINYINT)');
  const today='DATE(UTC_TIMESTAMP() - INTERVAL 3 HOUR)';
  for(const [i,{sku}] of finalItems.entries()){
    const sold=100-i;
    const cents=i===5?40000:i===6?30000:sold*200;
    await pool.execute('INSERT INTO carrito_invitado_ranking_arm VALUES (?,'+today+' - INTERVAL 14 DAY,'+today+' - INTERVAL 1 DAY,?,?,1,1,1,1)',[sku,sold,cents]);
  }
  await pool.query('CREATE TABLE carrito_invitado_beneficios_arm (etiqueta VARCHAR(80), metaCentavos INT, desde BIGINT, hasta BIGINT, aprobado TINYINT)');
  const now=Date.now();
  await pool.query('INSERT INTO carrito_invitado_beneficios_arm VALUES ?',[[
    ['Beneficio de ensayo',25000,now-60000,now+3600000,1],
    ['Beneficio sin aprobar',22000,now-60000,now+3600000,0],
    ['Beneficio vencido',21000,now-60000,now-1000,1]
  ]]);
}

async function variantes(pool){
  await offline(pool);
  // Reutilizar dos diseños del escenario de carrusel. El ítem de la línea por
  // decena y la referencia agotada no forman parte de los 20 códigos pedidos.
  await pool.query("UPDATE items SET nombre='Protector de cámara Metalizado' WHERE id=3");
  await pool.query("UPDATE items SET nombre='Protector de cámara Strass' WHERE id=1581");
  await pool.query("UPDATE items SET nombre='Protector de cámara Liso' WHERE id=1582");
  await pool.query("UPDATE item_detalle SET foto1_url='' WHERE item_id IN (4,1582)");
  await pool.query("UPDATE marcas SET nombre='Samsung' WHERE id=1");
  await pool.query("UPDATE articulos SET item_id=1582,modelo='A57' WHERE codigo_interno='TEST0003'");
  await pool.query("UPDATE ensayo_stock SET fisico=0 WHERE sku='TEST0003'");
  const models=['A57','A56','A55','A54','A53','A36','A35','A34','A33','A32','A26','A25','A24','A23','A22','A16','A15','A14','A13','A12'];
  for(const [i,{sku}] of finalItems.entries()){
    const [update]=await pool.execute('UPDATE articulos SET item_id=?,modelo=? WHERE codigo_interno=? AND item_id=3',
      [i<10?3:1581,models[i],sku]);
    assert.equal(update.affectedRows,1);
  }
  const products=finalItems.map(({sku,unitCents})=>({sku,unit_cents:unitCents,step:1}));
  products.push({sku:'TEST0003',unit_cents:200,step:1},{sku:'TEST0004',unit_cents:100,step:10});
  const cx=await pool.getConnection();
  try{
    const status=await publicar(cx,ficha(products,{version:'14.0'}),'lista-sintetica');
    assert.equal(status.estado,'activa',status.motivo);
  }finally{cx.release()}
}

function foto(path){
  const color=path.endsWith('alba.jpg')?'#9c6f99':'#4f7085';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'+
    '<rect width="100" height="100" fill="#edf2f6"/><rect x="14" y="14" width="72" height="72" rx="19" fill="'+color+'"/>'+
    '<g fill="#182838" stroke="#e0e7ed" stroke-width="4"><circle cx="36" cy="34" r="12"/>'+
    '<circle cx="36" cy="66" r="12"/><circle cx="65" cy="50" r="12"/></g><circle cx="65" cy="26" r="6" fill="#fff6d9"/></svg>';
}

async function run({page,origin,pool,capture}){
  await offline(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const pesos=process.env.GUEST_ARS_V161==='1'?require('./pesos.cjs'):null;
  const scope=page.locator('.browse');
  const button=(name,where=page)=>where.getByRole('button',{name,exact:true});
  const row=sku=>scope.locator('[data-quick-sku="'+sku+'"]');
  const card=sku=>scope.locator('.gridCards article').filter({hasText:sku});
  const search=scope.getByRole('searchbox',{name:'Buscar artículos'});
  const saved=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items??[]);
  const clear=async()=>{
    if(!await page.locator('aside.shown').count())await button('Abrir carrito').click();
    await button('Vaciar carrito').click();
    await button('Cerrar carrito').click();
    assert.deepEqual(await saved(),[]);
  };
  async function width(){
    const issues=await page.evaluate(()=>{
      const bad=document.documentElement.scrollWidth>innerWidth?['página']:[];
      for(const e of document.querySelectorAll('[data-quick-sku], [data-quick-design], [data-suggestion-sku], .fixedCart')){
        if(!e.clientWidth)continue;
        const b=e.getBoundingClientRect();
        if(e.scrollWidth>e.clientWidth+1||b.left<0||b.right>innerWidth+1)
          bad.push([e.dataset.quickSku||e.dataset.suggestionSku||e.tagName,e.clientWidth,e.scrollWidth]);
      }
      return bad;
    });
    assert.deepEqual(issues,[],'Desborde a '+page.viewportSize().width+' px: '+JSON.stringify(issues));
  }
  const advice=scope.locator('details[data-quick-advice]');
  async function showAdvice(visible){
    if(await advice.evaluate(e=>e.open)!==visible)await advice.locator('summary').click();
  }
  const section=kind=>advice.locator('[data-quick-section="'+kind+'"] [data-suggestion-sku]');
  const ids=kind=>section(kind).evaluateAll(list=>list.map(e=>e.dataset.suggestionSku));
  async function request(q,action){
    const response=page.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&r.request().method()==='POST'
      &&r.request().postDataJSON().familia==='Protectores'&&r.request().postDataJSON().q===q);
    await action();
    const result=await response;
    assert.equal(result.status(),200);
    const data=await result.json();
    assert(!/centavos|continuidad|cobertura|dispersion|verificado|Beneficio sin aprobar|Beneficio vencido/i.test(JSON.stringify(data)));
    return data;
  }
  async function compare(quick){
    // Misma operación en ambas vistas. Contamos eventos DOM de clic, escritura y
    // Enter, no desplazamientos, tiempos humanos ni operaciones de preparación.
    assert.deepEqual(await saved(),[]);
    await scope.evaluate(node=>{
      const events={click:0,input:0,keydown:0};
      const count=e=>{if(e.type!=='keydown'||e.key==='Enter')events[e.type]++};
      for(const type of Object.keys(events))node.addEventListener(type,count,true);
      node.finishCount=()=>{
        for(const type of Object.keys(events))node.removeEventListener(type,count,true);
        return events;
      };
    });
    for(const {sku,cantidad} of expected){
      const target=quick?row(sku):card(sku);
      if(!quick)await button('Agregar',target).click();
      const input=target.locator('input[inputmode="numeric"]');
      await input.click();
      await input.fill(String(cantidad));
    }
    await page.keyboard.press('Enter');
    const events=await scope.evaluate(node=>node.finishCount());
    assert.deepEqual(await saved(),expected);
    assert.deepEqual(events,{click:quick?20:40,input:20,keydown:1});
    await page.locator('.fixedCart').filter({hasText:'83 unidades'}).filter({hasText:'USD 205,00'}).waitFor();
    return events;
  }
  try{
    // Otro caso ya verificó el mínimo con una sola línea. Arrancar con carrito vacío.
    await clear();
    await button('Pedido rápido',scope).click();
    const data=await request('',()=>button('Protectores',scope).click());
    assert.equal(data.quick.minimumCents,20000);
    assert.deepEqual(data.quick.benefits.map(({label,targetCents})=>({label,targetCents})),[{label:'Beneficio de ensayo',targetCents:25000}]);
    assert(data.quick.benefits[0].until>Date.now());
    await row('TEST0004').waitFor();
    const pack=row('TEST0004'),input=pack.locator('input');
    if(pesos){
      await pesos.price(pack,100);
      await pesos.price(pack.locator('[data-pack-price]'),1000);
    }
    for(const invalid of ['3','-10','2.5','10000']){
      await input.fill(invalid);
      await input.press('Enter');
      await pack.locator('[data-quick-error]').waitFor();
      assert.deepEqual(await saved(),[]);
    }
    await input.fill('10');
    await input.press('Enter');
    assert.deepEqual(await saved(),[{sku:'TEST0004',cantidad:10}]);
    if(pesos)await pesos.price(pack.locator('[data-quick-subtotal]'),1000);
    await input.fill('11');
    await input.press('Enter');
    await button('Abrir carrito').click();
    await page.locator('aside [role=alert]').filter({hasText:'TEST0004'}).waitFor();
    assert(await button('Comprar como invitado').isDisabled());
    await button('Mantener cantidades anteriores',page.locator('aside')).click();
    assert.deepEqual(await saved(),[{sku:'TEST0004',cantidad:10}]);
    await button('Cerrar carrito').click();
    // Al montar el panel se vuelve a pedir la cotización. Evitar leer el monto
    // anterior justo cuando la pantalla lo retira para iniciar esa consulta.
    if(pesos){
      const rate=page.waitForResponse(r=>r.url()===origin+'/api/invitado/cotizacion'&&r.request().method()==='GET');
      await button('Abrir carrito').click();
      assert.equal((await rate).status(),200);
      await page.locator('aside [data-rate-notice]').filter({hasText:'USD 1 = ARS 1.500'}).waitFor();
    }else await button('Abrir carrito').click();
    await page.locator('aside [data-quick-progress]').filter({hasText:'USD 190,00'}).waitFor();
    if(pesos)await pesos.price(page.locator('aside [data-quick-progress]'),19000);
    await button('Cerrar carrito').click();
    await input.fill('0');
    await input.press('Enter');
    assert.deepEqual(await saved(),[]);
    await pool.query("UPDATE ensayo_stock SET fisico=0 WHERE sku='TEST0004'");
    trace('Rechazó múltiplo incorrecto, signo, decimal y exceso. Aceptó 10, indicó USD 190 faltantes y quitó con cero.');

    await request('TEST0003',()=>search.fill('TEST0003'));
    await section('alternatives').first().waitFor({state:'attached'});
    assert(await advice.evaluate(e=>e.open));
    assert.equal((await ids('top')).length,0);
    assert.equal((await ids('more')).length,0);
    assert.deepEqual(await ids('alternatives'),['PROTEC01']);
    if(pesos)await pesos.price(section('alternatives').first(),200);
    assert.equal(await row('TEST0003').count(),0);
    assert.deepEqual(await saved(),[]);
    await request('A57',()=>search.fill('A57'));
    await row('PROTEC01').waitFor();
    assert.equal(await scope.locator('[data-quick-sku]').count(),1);
    await request('PROTEC11',()=>search.fill('PROTEC11'));
    await row('PROTEC11').waitFor();
    assert.equal(await scope.locator('[data-quick-sku]').count(),1);
    await request('',()=>search.fill(''));
    await row('PROTEC20').waitFor();
    assert.equal(await scope.locator('[data-quick-sku]').count(),20);
    await section('top').first().waitFor({state:'attached'});
    await showAdvice(true);
    const top=await ids('top'),more=await ids('more');
    assert.deepEqual(top,['PROTEC01','PROTEC02','PROTEC03','PROTEC06','PROTEC07']);
    assert(more.length>0&&new Set([...top,...more]).size===top.length+more.length);
    if(pesos){
      await pesos.price(section('top').first(),200);
      await pesos.price(section('more').first(),250);
    }
    await advice.evaluate(el=>el.scrollIntoView({block:'start'}));
    await width();
    await capture('19-sugerencias');
    const suggestion=section('more').first();
    await suggestion.getByRole('button').click();
    assert.deepEqual(await saved(),[{sku:more[0],cantidad:1}]);
    assert(!(await ids('more')).includes(more[0]));
    await showAdvice(false);
    await clear();
    trace('Búsqueda A57 y SKU, agotado con opción compatible sin agregar sola. Tres por unidades + dos por facturación y surtido sin duplicados. Beneficios sin aprobar y vencidos excluidos.');

    const covers=scope.locator('[data-quick-design] img');
    assert.equal(await covers.count(),2);
    for(const cover of await covers.all()){
      await cover.scrollIntoViewIfNeeded();
      await cover.evaluate(e=>e.decode());
    }
    await button('Ver detalle PROTEC11',row('PROTEC11')).click();
    const gallery=page.locator('dialog[open]');
    await gallery.filter({hasText:'PROTEC11'}).waitFor();
    const photo=gallery.locator('img[data-main-photo]');
    await photo.evaluate(e=>e.decode());
    assert((await photo.getAttribute('src')).endsWith('/productos/1581/portada/alba.jpg'));
    if(pesos)await pesos.price(gallery,250);
    await button('Cerrar detalle',gallery).click();
    trace('Dos fotos de diseño para 20 variantes. Se abrió y cerró la foto del diseño y código correctos.');

    // Al cambiar de vista se reemplazan las fichas. Leer ambos importes
    // cuando termine la consulta y la ficha vuelva a aceptar cantidades.
    await request('',()=>button('Ver productos',scope).click());
    await card('PROTEC01').locator('fieldset:enabled').waitFor();
    if(pesos)await pesos.price(card('PROTEC01'),200);
    const normal=await compare(false);
    if(pesos){
      await pesos.price(page.locator('.fixedCart'),20500);
      await card('PROTEC01').evaluate(el=>el.scrollIntoView({block:'start'}));
      await capture('21-fichas-ars');
    }
    await clear();
    await button('Pedido rápido',scope).click();
    const fast=await compare(true);
    const total=o=>o.click+o.input+o.keydown;
    trace('Carga de 20 SKU, 83 unidades, USD 205 en ambas vistas. Eventos observados en fichas '+JSON.stringify(normal)+
      ', en lista '+JSON.stringify(fast)+'. Reducción '+((1-total(fast)/total(normal))*100).toFixed(1)+' % en la carga, sin contar navegación ni medir tiempo humano.');
    for(const {sku,cantidad,unitCents} of finalItems){
      const cell=row(sku).locator('[data-quick-subtotal]');
      const subtotal=await (pesos?cell.locator('[data-usd]'):cell).textContent();
      assert.equal(subtotal,'USD '+(cantidad*unitCents/100).toFixed(2).replace('.',','));
    }
    if(pesos){
      await pesos.price(page.locator('.fixedCart'),20500);
      await pesos.lines(scope.locator('[data-quick-sku]'),'Pedido rápido');
      await pesos.refresh({page,pool,origin,saved,capture});
    }
    await request('',()=>button('Ver productos',scope).click());
    await card('PROTEC01').locator('fieldset:enabled').waitFor();
    for(const {sku,cantidad} of expected)assert.equal(await card(sku).locator('input').inputValue(),String(cantidad));
    await button('Pedido rápido',scope).click();
    for(const {sku,cantidad} of expected)assert.equal(await row(sku).locator('input').inputValue(),String(cantidad));
    const designs=scope.locator('details').filter({has:page.locator('[aria-label="Filtrar por diseño"]')});
    await designs.locator('summary').click();
    await request('',()=>button('Protector de cámara Strass',designs).click());
    await row('PROTEC11').waitFor();
    assert.equal(await scope.locator('[data-quick-sku]').count(),10);
    assert.equal(await row('PROTEC01').count(),0);
    assert.deepEqual(await saved(),expected);
    await request('',()=>button('Quitar filtro',designs).click());
    await row('PROTEC01').waitFor();
    await designs.locator('summary').click();
    assert.deepEqual(await saved(),expected);
    trace('El filtro de diseño en pedido rápido muestra 10 de 20 y conserva los demás en el carrito.');
    for(const w of [320,360,390,1280]){
      await page.setViewportSize({width:w,height:w>900?880:844});
      await page.evaluate(()=>document.fonts.ready);
      await width();
      if(pesos){
        await pesos.price(row('PROTEC01'),200);
        await pesos.price(row('PROTEC01').locator('[data-quick-subtotal]'),1000);
      }
      if(w===390||w===1280){
        await page.evaluate(async()=>{
          window.scrollTo(0,0);
          for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
        });
        assert.equal(await page.locator('main header').count(),1);
        assert.equal(await page.evaluate(()=>document.querySelector('main header').getBoundingClientRect().top),0);
        await capture(''+(w===390?'17':'18')+'-rapido-'+w);
        if(w===390){
          await row('PROTEC01').evaluate(el=>el.parentElement.scrollIntoView({block:'start'}));
          await capture('20-modelos-390');
        }
      }
    }
    await page.setViewportSize({width:390,height:844});
    await page.reload();
    await button('Pedido rápido',scope).click();
    await row('PROTEC20').waitFor();
    assert.deepEqual(await saved(),expected);
    for(const {sku,cantidad} of expected)assert.equal(await row(sku).locator('input').inputValue(),String(cantidad));
    await button('Abrir carrito').click();
    const progress=page.locator('aside [data-quick-progress]');
    await progress.filter({hasText:'Alcanzaste el mínimo'}).filter({hasText:'USD 45,00'}).waitFor();
    assert.equal(await page.locator('aside .row').count(),20);
    await page.locator('aside .total').filter({hasText:'USD 205,00'}).waitFor();
    if(pesos){
      await pesos.price(page.locator('aside .total'),20500);
      await pesos.lines(page.locator('aside .row'),'Panel de la tienda');
      await pesos.price(progress,4500);
      await width();
      await capture('23-carrito-ars');
    }
    trace('20 subtotales y cantidades exactos al alternar vistas y recargar. Sin desborde horizontal en 320, 360, 390 y 1280 px. Mínimo alcanzado y USD 45 para la meta sintética. Pasa el mismo carrito a la ficha de alta.');
  }catch(e){
    console.error('Pedido rápido 1.6.0',String(e.stack||e).slice(0,1200));
    throw e;
  }
}
module.exports={seed,variantes,foto,run};
