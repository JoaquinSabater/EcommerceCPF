'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const banco=require('../differences/banco.cjs');
const family='Vidrios';
const query={q:'',familia:family,seleccion:[]};
const options=b=>{
  b.data.env.NEXT_PUBLIC_GUEST_DESIGNS_V158='1';
  return (more={})=>b.searchGuestPage(b.db,{...query,...more},false);
};
test('El filtro es optativo, exige subcategoría y acepta solo una clave opaca',async()=>{
  const b=banco(2);
  const diseno='a'.repeat(32);
  assert.equal(b.parseSearch({...query,diseno}),null);
  assert(!('designs' in await b.searchGuestPage(b.db,query,false)));
  const page=options(b);
  assert.deepEqual(b.parseSearch({...query,diseno}),{...query,diseno});
  for(const invalid of [123,{},'','A'.repeat(32),'0'.repeat(31),' '+diseno,'a'.repeat(33)]){
    assert.equal(b.parseSearch({...query,diseno:invalid}),null);
  }
  assert.equal(b.parseSearch({q:'',diseno}),null);
  assert(!('designs' in await page({familia:''})));
  assert.equal((await page({diseno})).products.length,0);
});
test('Diseño del ERP por identidad, incluso con títulos iguales y otras páginas. La selección se conserva',async()=>{
  const b=banco(55),page=options(b);
  b.data.articles.forEach((r,i)=>{r.item_id=i<49?1:2});
  const initial=await page();
  assert.equal(initial.products.length,24);
  assert.equal(initial.designs.length,2);
  const [a,bis]=initial.designs;
  assert.equal(a.title,bis.title);
  assert.notEqual(a.key,bis.key);
  for(const d of initial.designs){
    assert.deepEqual(Object.keys(d).sort(),['image','key','title']);
    assert.match(d.key,/^[a-f0-9]{32}$/);
  }
  const counts=[];
  for(const d of initial.designs){
    const request={diseno:d.key,seleccion:[b.sku(55)]};
    let result=await page(request);
    const unique=new Set();
    for(;;){
      assert.equal(result.picks[0].sku,b.sku(55));
      for(const item of result.products){assert(!unique.has(item.sku));unique.add(item.sku)}
      assert(!JSON.stringify(result).match(/"item_id"|"synonyms"|"cents"/));
      if(!result.next)break;
      await assert.rejects(page({cursor:result.next,diseno:d.key===a.key?bis.key:a.key}),b.StalePage);
      result=await page({...request,cursor:result.next});
    }
    counts.push(unique.size);
    const expected=unique.has(b.sku(1))?49:6;
    assert.equal(unique.size,expected);
    assert.equal((await page({...request,q:'A55'})).products.length,expected===6?1:0);
    assert.equal((await page({...request,familia:'Otra'})).products.length,0);
  }
  assert.deepEqual(counts.sort((x,y)=>x-y),[6,49]);
});
test('La miniatura se toma de la publicación vigente y el stock de otro modelo permite conservar el diseño',async()=>{
  const b=banco(5),page=options(b);
  const {articles,stocks,sheets}=b.data;
  articles[1].item_id=1;
  articles[2].title='No disponible';
  articles[2].step=10;
  b.data.list=b.lista(articles);
  articles[3].unit_cents=987654;
  articles[3].title='Precio distinto';
  articles[4].title='Otra familia';
  articles[4].category='Fundas';
  Object.assign(sheets[0],{cover:'productos/1/portada/test_1',photo:'productos/9/galeria/ajena'});
  stocks.set(b.sku(1),0);
  stocks.set(b.sku(3),9);
  const result=await page();
  assert.equal(result.designs.length,1);
  const [d]=result.designs;
  assert(d.image.endsWith('productos/1/portada/test_1.jpg'));
  assert(!JSON.stringify(result.designs).match(/ajena|No disponible|Precio distinto|Otra familia/));
  assert.deepEqual(result.products.map(p=>p.sku),[b.sku(2)]);
  stocks.set(b.sku(2),0);
  const empty=await page({diseno:d.key});
  assert.deepEqual(empty.designs,[]);
  assert.deepEqual(empty.products,[]);
  stocks.set(b.sku(3),10);
  const [newDesign]=(await page()).designs;
  assert.equal(newDesign.title,'No disponible');
  assert.notEqual(newDesign.key,d.key);
});
test('El carrusel conserva el orden numérico y evita una consulta por diseño',async()=>{
  const b=banco(812),page=options(b);
  b.data.articles.forEach((r,i)=>{r.title='Diseño '+(812-i)});
  const result=await page();
  assert.equal(result.designs.length,812);
  assert.equal(result.designs[1].title,'Diseño 2');
  assert.equal(result.designs[811].title,'Diseño 812');
  assert.equal(b.data.stockReads,3);
});
