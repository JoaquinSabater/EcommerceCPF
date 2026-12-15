'use strict';
// Último escenario de la tienda efímera. Misma lista sintética de 20 códigos en
// una página nueva. Se alteran únicamente los ítems de la muestra descartable.
const assert=require('node:assert/strict');
const path=require('node:path');
const sku=n=>'PROTEC'+String(n).padStart(2,'0');
async function preparar(pool){
  const [[server]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(server.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(server.offline),1);
  assert(['OFF','DISABLED'].includes(server.eventos));
  const rows=Array.from({length:20},(_,i)=>sku(i+1));
  const [known]=await pool.query('SELECT codigo_interno FROM articulos WHERE item_id=3 AND codigo_interno IN (?) ORDER BY codigo_interno',[rows]);
  assert.deepEqual(known.map(row=>row.codigo_interno),rows);
  // Tres fotos válidas y un diseño que se puede vender aunque no tenga imagen.
  const items=[
    [1581,'Alba',6,false,'productos/1581/portada/alba'],
    [1582,'Boreal',12,false,'productos/1582/portada/boreal'],
    [1583,'Coral',16,false,'productos/1583/portada/coral'],
    [1584,'Delta',19,false,''],
    [1585,'Reservado interno',20,true,'productos/1585/portada/retenida']
  ];
  let start=0;
  for(const [id,title,end,hidden,image] of items){
    await pool.execute('INSERT INTO items(id,nombre,subcategoria_id,de_a_10,disponible) VALUES(?,?,6,0,1)',[id,title]);
    await pool.execute('INSERT INTO item_detalle(item_id,contenido_especial,foto1_url) VALUES(?,?,?)',[id,+hidden,image]);
    const [changed]=await pool.query('UPDATE articulos SET item_id=? WHERE item_id=3 AND codigo_interno IN (?)',[id,rows.slice(start,end)]);
    assert.equal(changed.affectedRows,end-start);
    start=end;
  }
}
async function run({page,origin,pool}){
  assert.equal(process.env.NEXT_PUBLIC_GUEST_DESIGNS_V158,'1');
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  await preparar(pool);
  const seen=new Set();
  // La imagen se resuelve en memoria. No se abre ninguna conexión a la nube.
  await page.route('https://res.cloudinary.com/**',async route=>{
    const id=Number(/\/productos\/(\d+)\//.exec(route.request().url())?.[1]);
    seen.add(id);
    if(![1581,1582,1583].includes(id))return route.abort();
    const color=['#b8cdda','#59536a','#db856c'][id-1581];
    return route.fulfill({contentType:'image/svg+xml',body:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">'+
      '<rect x="19" y="9" width="62" height="62" rx="15" fill="'+color+'"/>'+
      '<g fill="#303741" stroke="white" stroke-width="3"><circle cx="38" cy="27" r="12"/>'+
      '<circle cx="60" cy="40" r="12"/><circle cx="38" cy="53" r="12"/></g></svg>'});
  });
  const group=page.getByRole('group',{name:'Filtrar por diseño',exact:true});
  const button=(parent,name)=>parent.getByRole('button',{name,exact:true});
  const cards=page.locator('.gridCards article');
  const waitCount=async n=>page.waitForFunction(n=>document.querySelectorAll('.gridCards article').length===n&&
    !document.querySelector('.found')?.textContent.includes('Cargando'),n);
  const width=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Desborde de la tienda');
  await page.goto(origin+'/invitado');
  await button(page,'Protectores').waitFor();
  assert.equal(await group.count(),0);
  const response=page.waitForResponse(r=>r.url()===origin+'/api/invitado/productos'&&r.request().method()==='POST'&&
    r.request().postDataJSON().familia==='Protectores');
  await button(page,'Protectores').click();
  const list=await (await response).json();
  assert.deepEqual(list.designs.map(d=>d.title),['Alba','Boreal','Coral','Delta']);
  assert(!/Reservado interno|retenida|PROTEC20|item_id/.test(JSON.stringify(list)));
  assert.equal(list.designs[3].image,null);
  const alba=button(group,'Alba'),boreal=button(group,'Boreal');
  await alba.waitFor();
  await page.waitForFunction(()=>document.querySelector('button[aria-label="Alba"] img')?.naturalWidth>0);
  await button(group,'Diseños siguientes').waitFor();
  await width();
  await alba.click();
  await waitCount(6);
  await cards.filter({hasText:'PROTEC01'}).getByRole('button',{name:'Agregar',exact:true}).click();
  await page.getByRole('button',{name:'Ver carrito · 1 unidad',exact:false}).first().waitFor();
  await alba.focus();
  await page.keyboard.press('ArrowRight');
  assert(await boreal.evaluate(e=>e===document.activeElement));
  await page.keyboard.press('Enter');
  await cards.filter({hasText:'PROTEC07'}).first().waitFor();
  assert.equal(await cards.filter({hasText:'PROTEC01'}).count(),0);
  const search=page.getByRole('searchbox',{name:'Buscar artículos'});
  await search.fill('PROTEC08');
  await waitCount(1);
  assert((await cards.first().textContent()).includes('PROTEC08'));
  await search.fill('PROTEC01');
  await page.getByText('No encontramos artículos.',{exact:false}).waitFor();
  assert.equal(await cards.count(),0);
  await search.fill('');
  await waitCount(6);
  await boreal.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await waitCount(3);
  await button(group,'Delta').focus();
  await page.keyboard.press('Escape');
  await waitCount(19);
  await alba.click();
  await waitCount(6);
  const chosen=cards.filter({hasText:'PROTEC01'});
  assert.equal(await chosen.getByRole('textbox').inputValue(),'1');
  await width();
  assert([...seen].every(id=>[1581,1582,1583].includes(id))&&seen.has(1581));
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:path.join(__dirname,'../whatsapp/05-disenos.png'),animations:'disabled'});
  await page.setViewportSize({width:1280,height:850});
  await width();
  await button(page.getByRole('group',{name:'Filtrar por subcategoría'}),'Todos').click();
  await waitCount(19);
  assert.equal(await group.count(),0);
  console.log('PASS · 4 diseños en móvil, búsqueda por modelo y código, navegación por teclado, cantidad conservada y escritorio. Un diseño de contenido especial queda fuera. Fotos de ensayo sin red.');
}
module.exports={run};
