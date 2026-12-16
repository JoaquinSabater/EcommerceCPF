'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const bank=require('./guest/differences/banco.cjs');

function shop(size=99,explore=false){
  const s=bank(size);
  Object.assign(s.data.env,{GUEST_QUICK_V160:'1',GUEST_BROWSE_V164:explore?'1':'0'});
  for(const [i,p] of s.data.articles.entries()){
    p.item_id=1;
    p.title='Protector Diseño 74 - Silky 2.0';
    p.category='Protectores silicona';
    p.model='A'+(size-i);
  }
  const read=(extra={},fast=true)=>s.searchGuestPage(s.db,s.parseSearch({
    q:'Silky 2.0',...(fast?{rapido:true}:{}),...(explore?{explorar:true}:{}),...extra
  }),true);
  return {...s,read,...s.load('./guestFamily')};
}

test('1.6.12 · solo el modo habilitado puede pedir el índice y no activa la exploración comercial',async()=>{
  const {parseSearch,data,read}=shop();
  for(const extra of [{rapido:1},{rapido:'true'},{rapido:true,explorar:true},
    {rapido:true,abrir:'desconocido'},{rapido:true,filtroDiseno:'74'},{rapido:true,filtroModelo:42}]){
    assert.equal(parseSearch({q:'',...extra}),null);
  }
  assert.equal((await read()).browse.ranked,false);
  data.env.GUEST_QUICK_V160='0';
  assert.equal(parseSearch({q:'',rapido:true}),null);
});

for(const mode of [false,true]){
  test('1.6.12 · 99 juntos desde el inicio, fichas de 24 y selección fuera del filtro · exploración '+mode,async()=>{
    const {read,sku,completeFamily,data}=shop(99,mode);
    const cards=await read({},false);
    assert.equal(cards.products.length,24);
    assert.ok(cards.next);
    const initial=await read();
    const {rows}=await completeFamily(initial,'',()=>assert.fail('Descarga innecesaria'));
    assert.equal(initial.next,null);
    assert.deepEqual(rows.map(p=>p.sku),Array.from({length:99},(_,i)=>sku(99-i)));
    const filtered=await read({filtroModelo:'A1',seleccion:[sku(2)]});
    assert.deepEqual(filtered.products.map(p=>p.sku),[sku(99)]);
    assert.deepEqual(filtered.picks.map(p=>p.sku),[sku(2)]);
    data.stocks.set(sku(2),0);
    const later=await read({seleccion:[sku(2)]});
    assert.equal(later.products.length,98);
    assert.equal(later.picks.length,0);
    assert(!later.products.some(p=>p.sku===sku(2)));
  });
}

test('1.6.12 · hasta abrir el diseño, el índice amplio no descarga todos los modelos',async()=>{
  const {read,completeFamily,data}=shop(123);
  data.articles[122].item_id=2;
  const index=await read();
  assert.equal(index.browse.designs.length,2);
  assert.equal(index.products.length,24);
  await completeFamily(index,'',()=>assert.fail('No se pidió ningún diseño'));
  const abrir=index.browse.designs.find(d=>d.count===122).key;
  const first=await read({abrir});
  const {rows}=await completeFamily(first,abrir,cursor=>read({abrir,cursor}));
  assert.equal(rows.length,122);
  assert.equal(new Set(rows.map(p=>p.sku)).size,122);
  assert.ok(rows.every(p=>p.designKey===abrir));
});

test('1.6.12 · diseño con versión decimal y marca, con y sin modelo de teléfono',async()=>{
  const {read,data,sku}=shop(4);
  data.articles[0].model='A20/A30';
  data.articles[1].model='S25 ULTRA';
  data.articles[2].model='S25';
  data.articles[3].brand='Motorola';
  for(const q of ['Silky 2.0 Samsung','Samsung Silky 2,0','funda Silky 2.0 Samsung']){
    assert.deepEqual((await read({q})).products.map(p=>p.sku).sort(),[sku(1),sku(2),sku(3)]);
  }
  for(const [model,i] of [['A30',1],['S25',3],['S25 Ultra',2]]){
    assert.deepEqual((await read({q:'Silky 2.0 Samsung '+model})).products.map(p=>p.sku),[sku(i)]);
  }
  assert.equal((await read({q:'Silky 2.0 Samsung A99'})).products.length,0);
});

test('1.6.12 · el selector del diseño limita las marcas y modelos sin perder otros diseños',async()=>{
  const {read,data}=shop(3);
  Object.assign(data.articles[2],{item_id:2,brand:'Motorola',model:'G10'});
  const all=await read();
  const filtroDiseno=all.browse.designs.find(d=>d.count===2).key;
  const chosen=await read({filtroDiseno,abrir:filtroDiseno});
  assert.deepEqual(chosen.browse.brands,['Samsung']);
  assert.deepEqual(chosen.browse.models,['A2','A3']);
  assert.equal(chosen.browse.designOptions.length,2);
});

test('1.6.12 · al cambiar el stock se descarta la tanda y se puede releer desde el inicio',async()=>{
  const {read,completeFamily,sku,data,StalePage}=shop(121);
  const first=await read();
  assert.equal(first.products.length,120);
  data.stocks.set(sku(43),0);
  await assert.rejects(completeFamily(first,'',cursor=>read({cursor})),StalePage);
  const {rows}=await completeFamily(await read(),'',()=>assert.fail());
  assert.equal(rows.length,120);
  assert.ok(!rows.some(p=>p.sku===sku(43)));
});

test('1.6.12 · no mezclar ediciones, diseños, SKU repetidos o fichas de otra página',async()=>{
  const {read,completeFamily}=shop(121);
  const first=await read(),last=await read({cursor:first.next});
  for(const invalid of [
    {...last,revision:'otra'},{...last,products:[]},{...last,products:[first.products[0]]},
    {...last,products:[{...last.products[0],designKey:'otro'}]},
    {...last,next:first.next},{...last,details:[]},{...last,browse:{...last.browse,total:123}}
  ])await assert.rejects(completeFamily(first,'',async()=>invalid));
  await assert.rejects(completeFamily({...first,next:null},'',()=>assert.fail()));
  const edited={...last,details:[{commercial:'Ficha final',images:[]}]};
  const {rows}=await completeFamily(first,'',async()=>edited);
  assert.equal(rows.length,121);
  assert.equal(rows[120].commercial,'Ficha final');
  assert.notEqual(rows[0].commercial,rows[120].commercial);
});
