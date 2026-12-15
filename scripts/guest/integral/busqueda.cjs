'use strict';
// Volumen sintético tras comprobar el pedido de dos líneas. Solo en el motor efímero.
const assert=require('node:assert/strict');
const {publicar}=require('../erp/lista.cjs');
const {ficha}=require('../erp/lista.test.cjs');
module.exports=async({p,pool,origin,btn,shot})=>{
  const [[db]]=await pool.query('SELECT DATABASE() AS actual, @@global.skip_networking AS offline');
  assert(Number(db.offline)===1&&/^tienda_[a-f0-9]{16}$/.test(db.actual));
  const n=1617,products=Array.from({length:n},(_,i)=>({sku:'QALAB'+String(i+1).padStart(4,'0'),unit_cents:150,step:i===7?10:1}));
  await pool.query("INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES (50,'Vidrio templado',6,0,1),(51,'Vidrio para pantalla',6,1,1)");
  await pool.query("INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado) VALUES ?",[products.map(({sku},i)=>[sku,1,i<8?'A57':i===8?'A57s':'G'+(i+1000),i<4?1:i<6?3:i===6?50:i===7?51:1,1.5,'SALA',0])]);
  // Diseño con nombre comercial sin la palabra cámara. Solo el código aprobado cambia de tipo.
  await pool.query("INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES (53,'Diseño Azul',6,0,1)");
  await pool.execute('UPDATE articulos SET item_id=53 WHERE codigo_interno=?',['QALAB0006']);
  await pool.query('INSERT INTO ensayo_stock VALUES ?',[products.map(x=>[x.sku,100,0])]);
  const publish=async ver=>{
    const cx=await pool.getConnection();
    try{const ret=await publicar(cx,ficha(products,{version:ver}),'lista-sintetica');assert.equal(ret.estado,'activa',ret.motivo)}
    finally{cx.release()}
  };
  if(process.env.GUEST_ERP_SHEETS==='1')await require('./fichas.cjs').fixtures(pool);
  await publish('12.0');
  const t0=Date.now();
  await p.goto(origin+'/invitado');
  const see=n=>p.locator('article').nth(n-1).waitFor();
  await see(24);const first=Date.now()-t0;
  const search=p.getByRole('searchbox');
  const fill=async(value,count)=>{
    await search.fill(value);
    await p.locator('.found').getByText(count+' '+(count===1?'producto':'productos'),{exact:true}).or(p.getByText(count+' '+(count===1?'producto':'productos'),{exact:true})).first().waitFor();
    assert.equal(await p.locator('article').count(),count);
  };
  await btn('Ver más productos').click();await see(48);
  assert.equal(new Set(await p.locator('article .sku').allTextContents()).size,48);
  await btn('Agregar',p.locator('article').first()).click();
  await pool.execute('UPDATE ensayo_stock SET fisico=0 WHERE sku=?',['QALAB0001']);
  await btn('Ver más productos').click();await see(71);
  await btn('Abrir carrito').click();
  await p.locator('aside').getByText('No disponible',{exact:true}).waitFor();
  assert(await btn('Revisar para confirmar').isDisabled());
  await btn('Cerrar carrito').click();
  await pool.execute('UPDATE ensayo_stock SET fisico=100 WHERE sku=?',['QALAB0001']);
  console.log('PASS · Al paginar se conserva la línea agotada sin precio anterior ni revisión habilitada.');
  await pool.query("INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES (52,'Diseño de ensayo',5,1,1)");
  await pool.execute('UPDATE articulos SET item_id=52 WHERE codigo_interno=?',['QALAB0001']);
  products[0].step=10;
  await publish('13.0');await btn('Ver más productos').click();
  await p.getByText(/El catálogo se actualizó/).waitFor();
  await see(24);assert.equal(await p.locator('article').count(),24);
  await btn('Abrir carrito').click();
  const panel=p.locator('aside');
  await panel.getByText('Tenés 1. Ahora se vende de a 10.').waitFor();
  assert(await btn('Revisar para confirmar').isDisabled());
  await btn('Cambiar a 10 unidades',panel).click();
  assert(await btn('Revisar para confirmar').isEnabled());
  assert.equal(await panel.locator('input').inputValue(),'10');
  await btn('Cerrar carrito').click();
  console.log('PASS · La presentación cambió a decena. La cantidad se corrige únicamente al aceptarla.');
  await fill('carcasa A 57',4);await shot('04-fundas');
  await search.fill('protector A57');await btn('Cámara').click();await see(2);
  assert.deepEqual((await p.locator('article .sku').allTextContents()).map(s=>s.split(' ')[0]),['QALAB0005','QALAB0006']);
  await fill('protector de pantalla A57',2);
  await pool.execute('UPDATE ensayo_stock SET fisico=9 WHERE sku=?',['QALAB0008']);
  await fill('vidrio para pantalla A57',1);
  const habitual=async (term,expected)=>{
    const result=await p.evaluate(async q=>{
      const r=await fetch('/api/search?q='+encodeURIComponent(q),{cache:'no-store'});
      if(!r.ok)return {status:r.status};
      const d=await r.json();
      return {status:r.status,skus:d.results.map(x=>x.codigo_interno).sort()};
    },term);
    assert.equal(result.status,200,'Estado de búsqueda habitual '+result.status);
    assert.deepEqual(result.skus,expected.map(i=>products[i-1].sku));
  };
  await habitual('funda A57',[1,2,3,4]);
  await habitual('carcasa A 57',[1,2,3,4]);
  await habitual('protector de lente A57',[5,6]);
  await habitual('protector de pantalla A57',[7]);
  await habitual('QALAB1617',[1617]);
  console.log('PASS · Tienda habitual con sesión en MySQL. Fundas, carcasas, cámara, pantalla sin lote incompleto y último código.');
  // Hacer llegar tarde una respuesta de la consulta anterior.
  let wake,release;
  const delayed=new Promise(r=>{wake=r}),resume=new Promise(r=>{release=r});
  const path='**/api/invitado/productos';
  const hold=async route=>{
    if(route.request().postDataJSON().q!=='funda A57')return route.continue();
    const response=await route.fetch();
    wake();await resume;
    await route.fulfill({response}).catch(()=>{});
  };
  await p.route(path,hold);
  await search.fill('funda A57');
  await Promise.race([delayed,new Promise((_,reject)=>setTimeout(()=>reject(Error('Sin consulta inicial')),5000).unref())]);
  await fill('QALAB1617',1);await see(1);
  release();await p.unroute(path,hold);
  await p.waitForTimeout(200);
  assert.equal(await p.locator('article').count(),1);
  console.log('PASS · La búsqueda lenta anterior no reemplazó al último SKU solicitado.');
  await p.locator('article').filter({hasText:'QALAB1617'}).waitFor();
  await btn('Abrir carrito').click();
  await p.locator('aside').getByText('QALAB0001',{exact:true}).waitFor();
  await btn('Quitar QALAB0001').click();await btn('Deshacer último cambio').click();
  await p.locator('aside').getByText('QALAB0001',{exact:true}).waitFor();
  console.log('PASS · 1.617 SKU. Dos páginas sin repetidos, reinicio por cambio de versión, A57, desambiguación, lote de diez, último SKU y deshacer.');
  if(process.env.GUEST_ERP_SHEETS==='1')await require('./fichas.cjs').queries({p,pool,origin});
  const times=await p.evaluate(async()=>{
    const ms=[];
    for(let i=0;i<100;i++){
      const q=['funda A57','case A-57','protector de cámara A57','vidrio para pantalla A57','QALAB1617'][i%5];
      const start=performance.now();
      const res=await fetch('/api/invitado/productos',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({q})});
      const data=await res.json();
      if(!res.ok||data.products.length!==[4,4,2,1,1][i%5])throw Error('Inconsistencia de resultados');
      ms.push(performance.now()-start);
    }
    return ms.sort((a,b)=>a-b);
  });
  console.log('MEDICIÓN · Chrome local, MySQL ficticio. Primera apertura con 24 tarjetas',first,'ms. 100 consultas HTTP sin espera de teclado, p50',Math.round(times[49]),'ms, p95',Math.round(times[94]),'ms.');
  if(process.env.GUEST_CATALOG_V154==='1'){
    const measures=await p.evaluate(async()=>{
      const delays=[];
      await Promise.all(Array.from({length:5},async(_,k)=>{
        for(let i=0;i<20;i++){
          const q=['funda A57','case A-57','protector de cámara A57','vidrio para pantalla A57','QALAB1617'][k];
          const start=performance.now();
          const res=await fetch('/api/invitado/productos',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({q})});
          const data=await res.json();
          if(!res.ok||data.products.length!==[4,4,2,1,1][k])throw Error('Cambió el resultado bajo carga');
          delays.push(performance.now()-start);
        }
      }));
      return delays.sort((a,b)=>a-b);
    });
    assert.equal(measures.length,100);
    console.log('PASS · 100 búsquedas, 5 consultas concurrentes en Chrome local y MySQL. Respuestas consistentes. p50',Math.round(measures[49]),'ms, p95',Math.round(measures[94]),'ms.');
  }
  const items=products.slice(0,20).map(({sku,step})=>({sku,cantidad:step}));
  await pool.execute('UPDATE ensayo_stock SET fisico=100 WHERE sku=?',['QALAB0008']);
  for(const width of [360,390]){
    await p.setViewportSize({width,height:width===360?800:844});
    await p.evaluate(items=>sessionStorage.setItem('cpf.invitado.v1',JSON.stringify({items,cartId:'b'.repeat(32),until:Date.now()+3600000})),items);
    await p.goto(origin+'/invitado');await see(24);await btn('Abrir carrito').click();
    const act=btn('Revisar para confirmar');await act.waitFor();
    const box=await act.boundingBox();
    assert(box&&box.y>=0&&box.y+box.height<=p.viewportSize().height);
    assert.equal(await p.locator('aside .row').count(),20);
    await shot('05-carrito-'+width);
    await p.locator('aside .row').last().scrollIntoViewIfNeeded();
    assert.equal(await p.locator('aside').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  }
  console.log('PASS · 20 SKU en 360 y 390 px. Acción visible al abrir y última línea accesible.');
  if(process.env.GUEST_CATALOG_V154==='1'){
    products[1].unit_cents=175;
    await pool.execute('UPDATE articulos SET precio_venta=1.75 WHERE codigo_interno=?',['QALAB0002']);
    await pool.execute('UPDATE ensayo_stock SET fisico=0 WHERE sku=?',['QALAB0003']);
    await publish('14.0');
    const ready=p.waitForResponse(r=>r.url().endsWith('/api/invitado/revisar')&&r.request().method()==='POST');
    await btn('Revisar para confirmar').click();
    const review=await ready;
    assert.equal(review.status(),409);
    assert.deepEqual((await review.json()).differences,[
      {sku:'QALAB0002',kind:'price',unitCents:175},{sku:'QALAB0003',kind:'stock'}]);
    const changedLine=panel.locator('.row').filter({hasText:'QALAB0002'});
    await changedLine.getByText('Cambió el precio unitario.',{exact:true}).waitFor();
    await changedLine.getByText('USD 1,75 c/u',{exact:true}).waitFor();
    const emptyLine=panel.locator('.row').filter({hasText:'QALAB0003'});
    await emptyLine.getByText(/La cantidad solicitada supera/).waitFor();
    await emptyLine.getByText('No disponible',{exact:true}).waitFor();
    assert(await btn('Revisar para confirmar').isDisabled());
    assert.equal(await panel.locator('.row').count(),20);
    assert.deepEqual(await p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1')).items),items);
    assert.equal(await btn('Confirmar pedido').count(),0);
    products[1].unit_cents=150;
    await pool.execute('UPDATE articulos SET precio_venta=1.50 WHERE codigo_interno=?',['QALAB0002']);
    await pool.execute('UPDATE ensayo_stock SET fisico=100 WHERE sku=?',['QALAB0003']);
    await publish('15.0');
    console.log('PASS · Carrito de invitados sin enlace. Cambio de precio y faltante simultáneos visibles por código, 20 renglones preservados y cierre bloqueado.');
  }
  if(process.env.GUEST_GALLERY_V153==='1')await require('./galeria.cjs')({p,pool,origin,btn,shot});
};
