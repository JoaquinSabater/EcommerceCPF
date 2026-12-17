'use strict';
// 1.6.13 · Tienda aislada. Orden de alta, código y nombre intencionalmente distintos.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {publicar}=require('../erp/lista.cjs');
const {ficha}=require('../erp/lista.test.cjs');
const {foto}=require('./silky164.cjs');
const trace=msg=>console.log('PASS · Pedido rápido 1.6.13 · '+msg);
const families=['Fundas lisas','Soportes','Vidrios'];
const [covers,stands,glass]=families;
// Un homónimo en dos subcategorías y un diseño sin stock que nunca debe contarse.
const items=[[40,2,'Ámbar'],[73,0,'Neo'],[82,1,'Neo'],[71,0,'Línea 10'],[74,0,'Línea 2'],[63,2,'Agotado']];
const sku=(id,n)=>'LAB1613'+id+n;
const item=id=>161300+id;
async function seed(pool){
  const [[db]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(db.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(db.offline),1);
  assert(['OFF','DISABLED'].includes(db.eventos));
  const [[prior]]=await pool.query("SELECT version FROM carrito_invitado_lista_arm WHERE archivo='lista-sintetica' AND estado='activa'");
  const articles=items.flatMap(([id])=>Array.from({length:7},(_,i)=>
    [sku(id,i),i?16131:16130,i?'A'+(7-i):'G14',item(id),1.25,'SALA',0]));
  const cx=await pool.getConnection();
  try{
    await cx.query("INSERT INTO marcas (id,nombre) VALUES (16130,'Motorola'),(16131,'Samsung')");
    await cx.query('INSERT INTO subcategorias (id,nombre,categoria_principal_id) VALUES ?',
      [families.map((name,i)=>[16130+i,name,1])]);
    await cx.query('INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
      [items.map(([id,i,name])=>[item(id),'Diseño '+id+' - '+name,16130+i,0,1])]);
    await cx.query('INSERT INTO item_detalle (item_id,foto1_url) VALUES ?',
      [items.map(([id])=>[item(id),'productos/'+item(id)+'/portada/silky'+id])]);
    await cx.query('INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado) VALUES ?',[articles]);
    await cx.query('INSERT INTO ensayo_stock (sku,fisico,comprometido) VALUES ?',
      [articles.map(([code,,,id])=>[code,id===item(63)?2:102,2])]);
    const rows=articles.map(([code])=>({sku:code,unit_cents:125,step:1}));
    const status=await publicar(cx,ficha(rows,{version:(Number(prior.version)+1)+'.0'}),'lista-sintetica');
    assert.equal(status.estado,'activa',status.motivo);
  }finally{cx.release()}
}

module.exports=async({pool,origin})=>{
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  await seed(pool);
  const orders=async()=>Number((await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n);
  const start=await orders(),dir=process.env.SUBCATEGORIAS_1613_CAPTURE;
  if(dir)assert(path.isAbsolute(dir)&&!path.resolve(dir).startsWith(path.resolve(__dirname,'../../..')+path.sep));
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  try{
    for(const width of [390,1280]){
      const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:width===390?844:960},serviceWorkers:'block'});
      const p=await ctx.newPage(),errors=[];
      p.on('pageerror',e=>errors.push(e.name));
      await ctx.route('**/*',r=>{
        const u=new URL(r.request().url());
        if(u.origin===origin&&!/\/(?:confirmar|revisar)$/.test(u.pathname))return r.continue();
        if(u.origin==='https://res.cloudinary.com'&&r.request().resourceType()==='image')
          return r.fulfill({contentType:'image/svg+xml',body:foto(u.pathname)});
        errors.push('Solicitud ajena al catálogo');return r.abort();
      });
      p.setDefaultTimeout(12000);
      const button=name=>p.getByRole('button',{name,exact:true});
      const field=name=>p.getByRole('combobox',{name,exact:true});
      const total=n=>p.locator('[data-browse-total="'+n+'"]').waitFor();
      const options=field('Diseño').locator('option:not([value=""])');
      const rows=p.locator('[data-quick-sku]');
      const input=id=>p.locator('[data-quick-sku="'+sku(id,0)+'"] input');
      const basket=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))?.items||[]);
      const capture=async label=>{
        if(!dir)return;
        await p.evaluate(async()=>{
          window.scrollTo(0,0);
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        });
        await p.screenshot({path:path.join(dir,'subcategorias-'+label+'-'+width+'.png'),fullPage:true,animations:'disabled'});
      };
      const all=[[covers,['Línea 2','Línea 10','Neo']],[stands,['Neo']],[glass,['Ámbar']]];
      const check=async(groups,choices=groups)=>{
        const labels=await options.evaluateAll(list=>list.map(o=>[o.textContent.split(' · Nº ')[0],o.value]));
        assert.deepEqual(labels.map(([name])=>name),choices.flatMap(([family,names])=>names.map(n=>family+' — '+n)));
        assert.equal(new Set(labels.map(([,key])=>key)).size,labels.length);
        const sequence=await p.locator('h2[data-quick-category],button[data-quick-design]').evaluateAll(nodes=>nodes.map(el=>({
          category:el.dataset.quickCategory,count:Number(el.dataset.designCount),key:el.dataset.quickDesign,
          text:el.innerText.replace(/\s+/g,' '),visible:!!el.getClientRects().length,overflow:el.scrollWidth>el.clientWidth+1
        })));
        let i=0;
        for(const [family,names] of groups){
          const heading=sequence[i++];
          assert.equal(heading.category,family);
          assert.equal(heading.count,names.length);
          assert(heading.text.includes(family));
          assert.equal(heading.text.match(/\d+ diseños?/)?.[0],names.length+(names.length===1?' diseño':' diseños'));
          for(const name of names){
            const design=sequence[i++];
            assert(design.text.includes(name));
            assert.equal(design.key,labels.find(([label])=>label===family+' — '+name)[1]);
          }
        }
        assert.equal(sequence.length,i);
        assert(sequence.every(el=>el.visible&&!el.overflow));
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Desborde a '+width+' px');
      };
      let step='Todos';
      try{
        await p.goto(origin+'/invitado');
        await p.locator('.gridCards article').first().waitFor();
        await button('Pedido rápido').click();
        await p.locator('h2[data-quick-category]').first().waitFor();
        await total(35);
        const filters=p.getByRole('group',{name:'Filtrar por subcategoría'});
        assert.deepEqual(await filters.getByRole('button').allTextContents(),['Todos',...families]);
        await check(all);
        assert.equal(await rows.count(),0);
        if(width===390){
          await p.setViewportSize({width:320,height:800});await check(all);
          await p.setViewportSize({width,height:844});
        }
        await capture('todos');
        const first=p.locator('button[data-quick-design]').first();
        await first.click();
        await rows.nth(6).waitFor();
        await check(all);
        await first.click();
        await rows.first().waitFor({state:'detached'});
        await check(all);
        trace(width+' px · Todos, 35 variantes, 3 subcategorías, 5 diseños, sin el agotado. Línea 2 antes de Línea 10.');
        step='homónimos';
        const select=async(index,n)=>{
          await field('Diseño').selectOption(await options.nth(index).getAttribute('value'));
          await total(n);
        };
        await select(3,7);
        await check([all[1]],all);
        await input(82).fill('3');await input(82).press('Enter');
        assert.deepEqual(await basket(),[{sku:sku(82,0),cantidad:3}]);
        await select(2,7);
        await input(73).waitFor();
        await check([[covers,['Neo']]],all);
        assert.equal(await input(73).inputValue(),'0');
        await input(73).fill('2');await input(73).press('Enter');
        const expected=[{sku:sku(82,0),cantidad:3},{sku:sku(73,0),cantidad:2}];
        assert.deepEqual(await basket(),expected);
        await capture('seleccion');
        step='marca y lista corta';
        await field('Diseño').selectOption('');
        await total(35);
        await field('Marca').selectOption('Motorola');
        await total(5);
        await check(all);
        assert.equal(await rows.count(),5);
        assert.equal(await input(82).inputValue(),'3');
        assert.equal(await input(73).inputValue(),'2');
        step='subcategoría';
        await filters.getByRole('button',{name:/^Fundas lisas$/i}).click();
        await total(21);
        await check([all[0]]);
        assert.equal(await rows.count(),21);
        assert.equal(await input(73).inputValue(),'2');
        assert.deepEqual(await basket(),expected);
        await filters.getByRole('button',{name:'Todos',exact:true}).click();await total(35);
        await check(all);
        await button('Ver productos').click();
        await p.locator('.gridCards article').first().waitFor();
        assert.equal(await p.locator('[data-quick-category]').count(),0);
        await button('Pedido rápido').click();
        await p.locator('h2[data-quick-category]').first().waitFor();
        await check(all);
        assert.deepEqual(await basket(),expected);
        step='consulta escrita';
        await p.getByRole('searchbox',{name:'Buscar artículos'}).fill('Neo');
        await total(14);
        await check([[covers,['Neo']],all[1]]);
        assert.equal(await input(82).inputValue(),'3');
        assert.equal(await input(73).inputValue(),'2');
        assert.deepEqual(await basket(),expected);
        assert.deepEqual(errors,[]);
        trace(width+' px · Dos diseños Neo independientes, cantidades preservadas con filtros de diseño, marca, subcategoría y vista.');
      }catch(error){
        console.error('Falló 1.6.13 · '+width+' px · '+step);
        await capture('error').catch(()=>{});
        throw error;
      }finally{await ctx.close()}
    }
    assert.equal(await orders(),start);
    trace('Sin pedidos nuevos ni solicitudes externas.');
  }finally{await browser.close()}
};
