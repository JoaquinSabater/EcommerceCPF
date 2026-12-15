'use strict';
// Dibujos sintéticos servidos en memoria sin consultar redes ni fotos de clientes.
const assert=require('node:assert/strict');
const sku=n=>'QALAB'+String(n).padStart(4,'0');
function sample(n){
  const color=['#24807c','#37578f','#b45f43','#795984'][n-1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <defs><linearGradient id="a" x2="1" y2=".65"><stop stop-color="${color}"/><stop offset=".56" stop-color="${color}" stop-opacity=".76"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>
  <rect width="800" height="800" fill="#f4f7fb"/><ellipse cx="409" cy="716" rx="184" ry="18" fill="#d6dfea"/>
  <g transform="rotate(${[6,-9,12,-3][n-1]},400,400)">
  <rect x="237" y="84" width="326" height="636" rx="62" fill="#243751"/>
  <rect x="231" y="77" width="326" height="636" rx="62" fill="url(#a)"/>
  <rect x="241" y="87" width="306" height="616" rx="52" fill="none" stroke="#ffffff" opacity=".5" stroke-width="4"/>
  <rect x="264" y="115" width="133" height="143" rx="36" fill="#f4f7fb" stroke="${color}" stroke-width="12"/>
  <circle cx="394" cy="400" r="107" fill="none" stroke="white" opacity=".35" stroke-width="14"/>
  <path d="M394 532v59" stroke="white" opacity=".35" stroke-linecap="round" stroke-width="14"/>
  <text text-anchor="middle" x="394" y="416" fill="#fff" font-size="54" font-family="Arial">0${n}</text></g></svg>`;
}
module.exports=async({p,pool,origin,btn,shot})=>{
  const [[d]]=await pool.query('SELECT DATABASE() AS db,@@global.skip_networking AS offline');
  assert(/^tienda_[a-f0-9]{16}$/.test(d.db)&&Number(d.offline)===1);
  const photo=(id,n)=>'productos/'+id+'/galeria/muestra_0'+n;
  for(const [id,count,cover] of [[60,1,'1'],[61,2,'foto2_url'],[62,3,'3'],[69,4,'2'],[67,4,'foto2_url'],[68,2,photo(68,2)]]){
    const slots=[1,2,3,4].map(n=>n<=count?photo(id,n):null);
    if(id===67){slots[2]=slots[1];slots[3]=photo(999,4)}
    await pool.execute('UPDATE item_detalle SET foto_portada=?,foto1_url=?,foto2_url=?,foto3_url=?,foto4_url=? WHERE item_id=?',[cover,...slots,id]);
  }
  await pool.execute('INSERT INTO item_fichas (item_id,revision,actual) VALUES (69,1,?)',[JSON.stringify({
    descripcion:'Funda flexible con bordes reforzados y acabado mate. Acceso a los botones laterales.',
    sinonimos:['funda','case']})]);
  const requests=[];
  const route='https://res.cloudinary.com/**';
  await p.route(route,async r=>{
    const match=/\/w_(\d+)\//.exec(r.request().url())||/c_limit,w_(\d+)\/productos\/([0-9]+)\/galeria\/muestra_0([1-4])\.jpg$/.exec(r.request().url());
    if(!match||!match[3])return r.abort('failed');
    requests.push([Number(match[1]),Number(match[2]),Number(match[3])]);
    await r.fulfill({status:200,contentType:'image/svg+xml',body:sample(Number(match[3]))});
  });
  const dlg=p.locator('dialog[open]');
  const main=dlg.locator('img[data-main-photo]');
  const opened=async(n)=>{
    await btn('Ver detalle '+sku(n)).click();await dlg.waitFor();
    assert((await dlg.textContent()).includes(sku(n)));
    assert(await dlg.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  };
  const close=async()=>{await btn('Cerrar detalle',dlg).click();await dlg.waitFor({state:'detached'})};
  const photoIs=async n=>p.waitForFunction(n=>{
    const img=document.querySelector('dialog img[data-main-photo]');
    return img?.complete&&img.naturalWidth>0&&img.src.endsWith('muestra_0'+n+'.jpg');
  },n,{timeout:4000});
  const emptyCart=()=>p.evaluate(()=>sessionStorage.removeItem('cpf.invitado.v1'));
  const selectFamily=async()=>{
    const changed=p.waitForResponse(r=>r.url().endsWith('/api/invitado/productos')&&r.request().postDataJSON()?.familia==='Fundas');
    await btn('Fundas').click();await changed;
    await btn('Ver detalle '+sku(19)).waitFor();
  };
  await p.setViewportSize({width:390,height:844});
  await emptyCart();await p.goto(origin+'/invitado');await btn('Ver detalle '+sku(10)).waitFor();
  await btn('Ver detalle '+sku(10)).scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>Array.from(document.querySelectorAll('article img')).some(i=>i.complete&&i.naturalWidth>0));
  assert(requests.length&&requests.every(([w])=>w===480));
  for(const [id,count,first] of [[16,0,0],[10,1,1],[11,2,2],[12,3,3],[17,2,2],[18,2,2],[19,4,2]]){
    await opened(id);
    if(!count)await dlg.getByText('Sin foto disponible').waitFor();
    else{
      await photoIs(first);
      assert.equal(await dlg.getByRole('button',{name:/^Ver foto /}).count(),count>1?count:0);
    }
    if(id===10){
      assert((await dlg.innerText()).includes('Adhesivos decorativos del equipo.'));
      assert.equal(await dlg.locator('p b').count(),0);
    }
    await close();
  }
  assert(!requests.some(([,id])=>id===999));
  console.log('PASS · Cero a cuatro fotos. Portada numérica, por campo y por ruta. Duplicados e imagen ajena excluidos. Grilla liviana, alta resolución solo al abrir y texto sin marcado.');
  await selectFamily();
  const search=p.getByRole('searchbox');
  await search.fill('funda');
  await btn('Ver detalle '+sku(19)).waitFor();
  await p.waitForFunction(()=>!document.querySelector('.found')?.innerText.includes('Cargando')&&document.querySelector('.found')?.innerText.includes('Mostrando'));
  const openBtn=btn('Ver detalle '+sku(19));
  await openBtn.evaluate(b=>b.scrollIntoView({block:'center'}));
  const top=await p.evaluate(()=>scrollY);
  assert(top>0);
  await opened(19);await photoIs(2);
  await dlg.getByText('Por unidad',{exact:true}).waitFor();
  assert((await dlg.innerText()).includes('USD 1,50'));
  await shot('06-galeria-movil');
  await btn('Ampliar foto',dlg).click();
  assert(Number(await main.getAttribute('data-zoom'))>1);
  await btn('Restablecer zoom',dlg).click();
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const b=await main.boundingBox(),x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2)-14;
  const touch=(type,offsets)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:offsets.map((dx,i)=>({x:x+dx,y,id:i+1}))});
  await touch('touchStart',[-26,26]);await touch('touchMove',[-64,64]);
  await p.waitForFunction(()=>Number(document.querySelector('dialog img[data-main-photo]')?.dataset.zoom)>1.5,undefined,{timeout:3000});
  await touch('touchEnd',[]);
  await btn('Restablecer zoom',dlg).click();
  await touch('touchStart',[65]);await touch('touchMove',[-65]);await touch('touchEnd',[]);
  await photoIs(1);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();
  await btn('Agregar al carrito',dlg).click();
  await dlg.getByText('1 unidad en el carrito').waitFor();
  await close();
  assert.equal(await search.inputValue(),'funda');
  assert.equal(await btn('Fundas').getAttribute('aria-pressed'),'true');
  assert(await openBtn.evaluate(e=>document.activeElement===e));
  assert(Math.abs(await p.evaluate(()=>scrollY)-top)<3);
  assert.equal(await p.locator('article').filter({hasText:sku(19)}).locator('input').inputValue(),'1');
  console.log('PASS · 390 px. Zoom de dos dedos y deslizamiento emulados, agregado desde detalle, retorno al mismo filtro, texto, cantidad, foco y posición.');
  await p.setViewportSize({width:1360,height:900});
  await opened(19);await photoIs(2);
  await p.keyboard.press('ArrowRight');await photoIs(1);
  await p.keyboard.press('ArrowLeft');await photoIs(2);
  await btn('Ver foto 4',dlg).click();await photoIs(4);
  await btn('Foto siguiente',dlg).click();await photoIs(2);
  await shot('07-galeria-escritorio');
  await p.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
  await opened(1);
  await dlg.getByText('De a 10',{exact:true}).waitFor();
  await btn('Agregar al carrito',dlg).click();
  await dlg.getByText('10 unidades en el carrito').waitFor();
  await close();
  const lines=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1')).items);
  assert.deepEqual(lines,[{sku:sku(19),cantidad:1},{sku:sku(1),cantidad:10}]);
  console.log('PASS · Escritorio, flechas, miniaturas, cierre con Escape, agregado por decena y por unidad. Sin envío de pedidos adicionales.');
};
