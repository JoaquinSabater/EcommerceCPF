'use strict';
// Ensayo web directo en un contexto móvil limpio, sin cuenta ni vínculo de WhatsApp.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const path=require('node:path');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const profile={
  business:'Comercio de ensayo',cuit:'30000000015',contact:'Contacto de prueba',
  phone:'1100000041',email:'ensayo@example.invalid',address:'Calle de prueba 123',
  city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000'
};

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
  const query=async(q,args=[])=>(await pool.execute(q,args))[0];
  const count=async()=>Number((await query('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n);
  const before=await count();
  const button=name=>page.getByRole('button',{name,exact:true});
  const title=name=>page.getByRole('heading',{name,exact:true});
  const field=name=>page.locator('[name="'+name+'"]');
  const card=page.locator('.gridCards article').first();
  const capture=async file=>page.screenshot({path:path.join(__dirname,'../whatsapp/'+file+'.png'),animations:'disabled'});
  const values=Object.values(profile).filter(v=>v.length>5);
  const containsData=s=>values.some(v=>s.includes(v)||s.includes(encodeURIComponent(v))||s.includes(encodeURIComponent(v).replaceAll('%20','+')));
  let blocked=0;
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url());
    if(!containsData(req.url())){
      if(url.origin===origin)return r.fallback();
      // Único recurso remoto admisible, resuelto siempre en memoria sin salir al CDN.
      if(url.origin==='https://res.cloudinary.com'&&req.resourceType()==='image'&&req.method()==='GET'&&
        !url.search&&url.pathname.endsWith('/productos/3/portada/muestra_3.jpg')&&
        !containsData(JSON.stringify(req.headers()))){
        return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><circle cx="50" cy="40" r="30" fill="#bacad9"/></svg>'});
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
  async function review(selection){
    const cart={cartId:randomBytes(16).toString('hex'),items:selection,until:Date.now()+3600000};
    await page.evaluate(data=>sessionStorage.setItem('cpf.invitado.v1',JSON.stringify(data)),cart);
    await page.reload();
    await open();
    await button('Comprar como invitado').click();
    await title('Datos para tu pedido').waitFor();
    assert.equal(await page.locator('input[type=password]').count(),0);
    for(const [name,value] of Object.entries(profile)){
      if(name==='province')await field(name).selectOption(value);
      else await field(name).fill(value);
    }
    await field('addressConfirmed').check();
    await privacy();
    await button('Revisar pedido').click();
    await title('Revisá tu pedido').waitFor();
    assert(await button('Confirmar pedido').isDisabled());
    await privacy();
  }
  await page.goto(origin+'/invitado');
  await card.waitFor();
  await review(items.slice(0,1));
  await page.getByRole('alert').filter({hasText:/mínimo/}).waitFor();
  assert(await field('accepted').isDisabled());
  await button('Volver al carrito').click();
  await card.waitFor();
  assert.equal(await count(),before);
  await review(items);
  await page.getByText('20 códigos · 83 unidades',{exact:true}).waitFor();
  await page.getByText('USD 205,00',{exact:true}).waitFor();
  assert.equal(await page.locator('main li').count(),20);
  await field('accepted').check();
  await capture('09-web-revision');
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
  await capture('10-web-recibo');
  // Mismo pedido de veinte códigos. La tienda nunca obtiene credenciales de aprobación.
  const {validar,ver}=require('./validar.cjs');
  const [data]=await query('SELECT cliente_id,revision,huella FROM arm_solicitudes WHERE pedido_id=?',[id]);
  const documento={pedido_id:id,revision:data.revision,huella:data.huella};
  const validarComo=async(usuario_id,rol)=>{
    const cx=await pool.getConnection();
    try{
      const actor={usuario_id,rol,...documento};
      const vista=await ver(cx,actor);
      assert.equal(vista.lineas.length,20);
      return await validar(cx,{...actor,decision:'aprobar',referencia:randomBytes(16).toString('hex'),vence:Date.now()+600000});
    }finally{cx.release()}
  };
  await query("INSERT INTO arm_validadores(usuario_id,rol,activo) VALUES(8,'ventas',1),(9,'administracion',1)");
  const enable=()=>query('UPDATE clientes SET habilitado=1 WHERE id=?',[data.cliente_id]);
  const convert=()=>query('INSERT INTO pedidos(id,cliente_id,vendedor_id,pedido_preliminar_id) VALUES(992,?,901,?)',[data.cliente_id,id]);
  await assert.rejects(enable(),{code:'ER_SIGNAL_EXCEPTION'});
  assert.equal((await validarComo(8,'ventas')).estado,'pendiente');
  await assert.rejects(enable(),{code:'ER_SIGNAL_EXCEPTION'});
  await assert.rejects(convert(),{code:'ER_SIGNAL_EXCEPTION'});
  assert.equal((await validarComo(9,'administracion')).estado,'aprobado');
  assert.equal((await query('SELECT id FROM pedidos WHERE cliente_id=?',[data.cliente_id])).length,0);
  await page.reload();await open();await page.getByText(/aprobaron tus datos/).waitFor();
  await capture('11-web-aprobado');
  await enable();await convert();
  const [link]=await query('SELECT definitivo_id FROM arm_pedidos_definitivos WHERE pedido_id=?',[id]);
  assert.equal(link.definitivo_id,992);
  await page.reload();await open();await page.getByText(/ya pasó a definitivo/).waitFor();
  await checkId();await privacy();
  console.log('PASS · Web. Sin las dos áreas no hay alta ni conversión. Dos aprobaciones conservan el preliminar. Conversión expresa, estado consultable y origen enlazado.');
  assert.equal(await count(),before+1);
  assert.equal((await query('SELECT pedido_id FROM carrito_invitado_acuses WHERE pedido_id=?',[id])).length,1);
  console.log('PASS · Web directa móvil. Mínimo, 20 códigos / 83 unidades / USD 205, ficha sin persistencia ni salida externa, alta inhabilitada y acuse único recuperado al recargar.');
}
module.exports={run};
