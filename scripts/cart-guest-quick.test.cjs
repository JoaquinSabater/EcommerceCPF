'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const banco=require('./guest/differences/banco.cjs');

function fixture(){
  const seed=banco(20),b={...seed,...seed.data};
  Object.assign(b.env,{GUEST_QUICK_V160:'1',NEXT_PUBLIC_GUEST_DESIGNS_V158:'1',GUEST_FIRST_MIN_CENTS:'20000'});
  const {sku}=b;
  const {quickWindow}=b.load('./guestQuick');
  const periodo=quickWindow(Date.now());
  const rank=b.articles.map((p,i)=>({sku:p.sku,unidades:50-i,centavos:String((i+1)*2000),
    continuidad:1,dispersion:1,cobertura:1,verificado:1,desde:periodo.from,hasta:periodo.through}));
  const now=Date.now();
  const benefit={etiqueta:'Meta de ensayo',metaCentavos:25000,aprobado:1,desde:now-1000,hasta:now+60_000};
  const deals=[benefit];
  const db={execute:async(sql,args)=>{
    if(sql.includes('carrito_invitado_ranking_arm')){
      assert.match(sql,/r.desde=\? AND r.hasta=\?/);
      const [keys,from,through]=args;
      const ids=new Set(JSON.parse(keys));
      return [rank.filter(r=>ids.has(r.sku)&&r.desde===from&&r.hasta===through)];
    }
    if(sql.includes('carrito_invitado_beneficios_arm'))return [deals];
    return b.db.execute(sql,args);
  }};
  const run=(query={},priced=true,connection=db)=>b.searchGuestPage(connection,{q:'',familia:'Vidrios',seleccion:[],...query},priced);
  return {...b,run,rank,deals,benefit,periodo,sku,quickWindow,connection:db};
}
const codes=arr=>arr.map(p=>p.sku);

test('14 días completos en Buenos Aires, incluso en el cambio de año',()=>{
  const {quickWindow}=fixture();
  assert.deepEqual(quickWindow(Date.parse('2026-01-02T02:59:59.999Z')),{from:'2025-12-18',through:'2025-12-31'});
  assert.deepEqual(quickWindow(Date.parse('2026-01-02T03:00:00Z')),{from:'2025-12-19',through:'2026-01-01'});
});

test('Referencia de diseño estable entre listado, carrusel y selección. Desactivar no conserva marcas en caché',async()=>{
  const {run,articles,sku,env}=fixture();
  articles[1].item_id=articles[0].item_id;
  // Sin fichas para este caso en que dos variantes comparten ítem.
  env.GUEST_ERP_SHEETS='0';
  const query={seleccion:[sku(1)]};
  const unfiltered=await run({...query,familia:''});
  const page=await run(query);
  const key=page.products[0].designKey;
  assert.match(key,/^[a-f0-9]{32}$/);
  assert.equal(unfiltered.products[0].designKey,key);
  assert.equal(page.products[1].designKey,key);
  assert.notEqual(page.products[2].designKey,key);
  assert(page.designs.some(row=>row.key===key));
  assert.equal(page.picks[0].designKey,key);
  assert.deepEqual(codes((await run({...query,diseno:key})).products),[sku(1),sku(2)]);
  env.GUEST_QUICK_V160='0';
  const legacy=await run(query);
  assert(!('quick' in legacy));
  assert(!('designKey' in legacy.products[0]));
  assert.notEqual(legacy.revision,page.revision);
});

test('3 referencias por unidades + 2 por importe, sin repetir equipo ni revelar métricas',async()=>{
  const {run,rank,articles,periodo,sku,benefit}=fixture();
  articles[1].model=articles[0].model;
  rank[0].dispersion=0;
  rank[19].cobertura=0;
  const {quick}=await run({seleccion:[sku(5)]});
  assert.deepEqual(codes(quick.top),[1,3,4,20,19].map(sku));
  assert.deepEqual(codes(quick.more),[6,7,8,9,10].map(sku));
  assert.equal(quick.from,periodo.from);assert.equal(quick.through,periodo.through);
  assert.equal(quick.partial,true);assert.equal(quick.caution,false);
  assert.doesNotMatch(JSON.stringify(quick),/"(item_id|centavos|unidades|verificado|kind|continuidad|spread|amount|units|libre|sinonimos)":/);
  assert.equal(quick.minimumCents,20000);
  assert.deepEqual(quick.benefits,[{label:'Meta de ensayo',targetCents:25000,until:benefit.hasta}]);
  assert.equal(quick.top[0].cents,200);
  assert.equal(quick.top[1].cents,250);
});

test('Omitir falta de stock, lista discordante, período o controles inválidos y familias distintas',async()=>{
  const {run,rank,articles,stocks,sku}=fixture();
  stocks.set(sku(1),0);
  articles[1].unit_cents=10;
  rank[2].continuidad=0;
  rank[3].verificado=0;
  rank[4].hasta='2000-01-01';
  articles[5].category='Fundas';
  rank[6].centavos=-1;
  rank[7].unidades=0;
  rank[8].dispersion=null;
  assert.deepEqual(codes((await run()).quick.top),[9,10,11,20,19].map(sku));
  rank.push({...rank[9]});
  assert.deepEqual((await run()).quick.top,[]);
  assert.deepEqual((await run({familia:''})).quick.more,[]);
});

test('Sugerencias · la dispersión heredada, ausente o nula no ordena ni alerta',async()=>{
  const {run,rank,sku}=fixture();
  for(const [i,r] of rank.entries()){
    r.unidades=25;r.centavos=10000;
    r.dispersion=[0,null,'0',undefined,'1',1][i%6];
  }
  const {quick}=await run();
  assert.deepEqual(codes(quick.top),[1,2,3,4,5].map(sku));
  assert.equal(quick.caution,false);
  assert.equal(quick.partial,false);
});

test('Sin vistas de apoyo el catálogo sigue operativo, con surtido sin ranking ni beneficios inventados',async()=>{
  const {run,db,sku}=fixture();
  const result=await run({seleccion:[sku(1)]},true,db);
  assert.equal(result.products.length,20);
  assert.deepEqual(result.quick.top,[]);
  assert.deepEqual(result.quick.benefits,[]);
  assert.deepEqual(codes(result.quick.more),[2,3,4,5,6].map(sku));
});

test('No publicar referencias agotadas ni ofrecer otro modelo, tipo o marca como alternativa',async()=>{
  const {run,articles,stocks,sku}=fixture();
  stocks.set(sku(1),0);
  for(const n of [2,3,4,5,6,7,8])articles[n-1].model=articles[0].model;
  articles[2].brand='Otra';
  articles[3].title='Vidrio de pantalla';
  articles[4].category='Fundas';
  articles[5].model+=' Pro';
  stocks.set(sku(7),0);
  const query={q:sku(1).toLowerCase(),seleccion:[sku(8)]};
  const result=await run(query);
  assert.equal(result.products.length,0);
  assert.deepEqual(result.quick.alternatives.map(it=>[it.sku,codes(it.options)]),[[sku(1),[sku(2)]]]);
  const selected=await run({seleccion:[sku(1)]});
  assert.equal(selected.picks.length,0);
  assert.deepEqual(codes(selected.quick.alternatives[0].options),[sku(2),sku(8)]);
  stocks.set(sku(1),2);
  assert.deepEqual((await run(query)).quick.alternatives,[]);
});

test('Solo metas vigentes para precios públicos. Sin precios se ocultan todos los importes',async()=>{
  const {run,deals,benefit,env}=fixture();
  for(const change of [{aprobado:0},{desde:Date.now()+60000},{hasta:Date.now()-10},{metaCentavos:-1},
    {etiqueta:'<b>Test</b>'},{etiqueta:'https://example.invalid'}])deals.push({...benefit,...change});
  env.GUEST_FIRST_MIN_CENTS='0';
  const result=await run();
  assert.equal(result.quick.minimumCents,undefined);
  assert.deepEqual(result.quick.benefits,[{label:'Meta de ensayo',targetCents:25000,until:benefit.hasta}]);
  const hidden=await run({},false);
  assert.doesNotMatch(JSON.stringify(hidden),/"(cents|minimumCents|targetCents)":/);
  assert.deepEqual(hidden.quick.benefits,[]);
});

test('Una falla de stock fuera de la página conserva los artículos ya verificados y las metas',async()=>{
  const {run,sku,connection,env}=fixture();
  env.NEXT_PUBLIC_GUEST_DESIGNS_V158='0';
  let failures=0;
  const db={execute(sql,args){
    if(sql.includes(' AS libre FROM articulos')&&args.includes(sku(20))){
      ++failures;
      throw Error('Falla de stock simulada');
    }
    return connection.execute(sql,args);
  }};
  const result=await run({q:sku(1)},true,db);
  assert.equal(failures,1);
  assert.deepEqual(codes(result.products),[sku(1)]);
  assert.deepEqual(result.quick.top,[]);
  assert.deepEqual(result.quick.more,[]);
  assert.equal(result.quick.benefits.length,1);
});
