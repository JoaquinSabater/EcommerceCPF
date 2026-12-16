'use strict';
// Todas las referencias, los equipos y los movimientos son de ensayo.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const bank=require('./guest/differences/banco.cjs');
const {commercialName,compareDesign,compareVariant}=bank().load('./guestAlphabet');

test('Pedido rápido · A–Z por nombre comercial, sin perder identificadores ni nombres sin prefijo',()=>{
  const titles=[
    'Protector Diseño 74 - Silky 2.0','Protector Diseño 63 - SILKY 1.8 CON FRASES',
    'PROTECTOR DISEÑO 108 – CURVY','Funda Diseño 2 - Silky 10','Diseño 132 - Bubble Case',
    'Protector Diseño 131 - Árbol','Diseño 6 - Silky 2.0'
  ];
  const rows=titles.map((title,i)=>Object.freeze({title,category:'Fundas',key:String(i)}));
  const sorted=rows.slice().sort(compareDesign);
  assert.deepEqual(sorted.map(d=>commercialName(d.title)),[
    'Árbol','Bubble Case','CURVY','SILKY 1.8 CON FRASES','Silky 2.0','Silky 2.0','Silky 10']);
  assert.deepEqual(rows.map(d=>d.title),titles);
  assert.equal(commercialName('Diseño 74'),'Diseño 74');
  assert.equal(commercialName('Protector 360 - Full'),'Protector 360 - Full');
  assert.equal(commercialName('Funda Diseño N° 73 — Silky Line 2.0 - FE'),'Silky Line 2.0 - FE');
});

test('Pedido rápido · desempates de modelos por código natural y conservación de modelos compartidos',()=>{
  const items=[
    ['Samsung','A20/A30','AZ10001'],['Samsung','A20s','AZ10002'],['Apple','iPhone 14','AZ10003'],
    ['Samsung','A10','AZ10004'],['Samsung','A2','AZ00010'],['Samsung','A2','AZ00009'],
    ['Apple','iPhone 9','AZ10005']
  ].map(([brand,model,sku])=>({brand,model,sku}));
  const sorted=items.slice().sort(compareVariant);
  assert.deepEqual(sorted.map(p=>p.sku),['AZ10005','AZ10003','AZ00009','AZ00010','AZ10004','AZ10001','AZ10002']);
  assert.equal(sorted[5].model,'A20/A30');
});

function fixture(size,sales){
  const s=bank(size),queries=[];
  Object.assign(s.data.env,{GUEST_QUICK_V160:'1',GUEST_BROWSE_V164:'1'});
  for(const [i,p] of s.data.articles.entries()){
    p.item_id=i<126?1:2;
    p.category='Protectores silicona';
    p.title=i<126?'Protector Diseño 74 - Silky 2.0':'Protector Diseño 132 - Bubble Case';
    if(i===125)p.brand='Apple';
  }
  const db={async execute(query,args){
    if(!query.includes('carrito_invitado_ranking_arm'))return s.db.execute(query,args);
    const requested=new Set(JSON.parse(args[0]));
    queries.push(requested);
    return [sales.map(([n,unidades,centavos,fields])=>({sku:s.sku(n),unidades,centavos,
      continuidad:1,cobertura:1,verificado:1,...fields})).filter(sale=>requested.has(sale.sku))];
  }};
  function find(extra={},priced=true){
    const query=s.parseSearch({q:'funda silicona',explorar:true,...extra});
    return s.searchGuestPage(db,query,priced);
  }
  return {find,queries,sku:s.sku,stock:s.data.stocks};
}
const ids=products=>products.map(p=>p.sku);
test('Pedido rápido · primero ordena los 126 modelos disponibles y luego corta la página de 120',async()=>{
  const {find,sku,queries}=fixture(129,[
    [129,100,500],[124,90,900],[123,80,240],[122,70,250],[125,40,1800],[121,60,1200]
  ]);
  const all=await find();
  const leaders=[129,124,123,125,121].map(sku);
  assert.equal(all.browse.total,129);
  assert.deepEqual(ids(all.products.slice(0,5)),leaders);
  assert.deepEqual(ids(all.browse.best),leaders);
  const abrir=all.browse.designs.find(d=>d.count===126).key;
  const first=await find({abrir}),next=await find({abrir,cursor:first.next});
  assert.equal(first.products.length,120);
  assert.equal(next.products.length,6);
  assert.equal(next.next,null);
  assert.deepEqual(ids([...first.products,...next.products]),[sku(126),...Array.from({length:125},(_,i)=>sku(i+1))]);
  for(const page of [first,next]){
    assert.deepEqual(ids(page.browse.best),leaders);
    assert.deepEqual(page.browse.designs,all.browse.designs);
  }
  assert.equal(queries.length,3,'Una sola lectura de ventas por consulta de coincidencias');
});

test('Pedido rápido · solo destacan ventas verificadas del filtro y con stock, sin completar el cupo',async()=>{
  const {find,sku,queries,stock}=fixture(126,[
    [126,100,1000],[9,80,400],[8,60,300],[3,50,100],[4,1,750],
    [1,1000,1200,{verificado:0}],[2,900,9000,{continuidad:0}]
  ]);
  stock.set(sku(9),0);
  const page=await find({filtroMarca:'Samsung'},false);
  assert.deepEqual(ids(page.browse.best),[8,3,4].map(sku));
  assert.equal(queries.length,1);
  assert(!queries[0].has(sku(126))&&!queries[0].has(sku(9)));
  assert.doesNotMatch(JSON.stringify(page.browse.best),/"(units|sales|amount|cents|unidades|centavos|verificado|cobertura|continuidad|item_id|synonyms)":/);
  const noSales=await find({filtroModelo:'A2'});
  assert.equal(noSales.browse.total,1);
  assert.equal(noSales.browse.ranked,false);
  assert.deepEqual(noSales.browse.best,[]);
});

test('Pedido rápido · sin fuente o con ventas duplicadas no hay destacados, permanecen los modelos',async()=>{
  for(const sales of [[],[[3,40,400],[3,40,400]]]){
    const {find}=fixture(32,sales);
    const initial=await find();
    assert.deepEqual(initial.browse.best,[]);
    const opened=await find({abrir:initial.browse.designs[0].key});
    assert.deepEqual(opened.browse.best,[]);
    assert.equal(opened.products.length,32);
  }
});

test('Pedido rápido · Diseño reduce el surtido y los destacados, conserva las demás opciones y el carrito',async()=>{
  const {find,sku}=fixture(129,[[1,120,400],[129,100,500],[128,99,600],[2,80,800]]);
  const all=await find(),d=all.browse.designs.find(d=>d.count===3);
  const selected=await find({filtroDiseno:d.key,abrir:d.key,seleccion:[sku(1)]});
  assert.equal(selected.browse.total,3);
  assert.equal(selected.browse.designOptions.length,2);
  assert.deepEqual(selected.browse.designs,[d]);
  assert.deepEqual(ids(selected.browse.best),[sku(129),sku(128)]);
  assert.deepEqual(ids(selected.picks),[sku(1)]);
  const none=await find({filtroDiseno:'f'.repeat(32)});
  assert.equal(none.browse.total,0);
  assert.deepEqual(none.browse.best,[]);
  assert.deepEqual(none.products,[]);
  const bank167=bank(1);
  Object.assign(bank167.data.env,{GUEST_QUICK_V160:'1',GUEST_BROWSE_V164:'1'});
  for(const bad of ['','   ',99,{},'a'.repeat(33),'Z'.repeat(32)])
    assert.equal(bank167.parseSearch({q:'',explorar:true,filtroDiseno:bad}),null);
});
