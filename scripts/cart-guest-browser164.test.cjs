'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const bank=require('./guest/differences/banco.cjs');

function sample(size=126){
  const s=bank(size);
  const {env,articles}=s.data;
  Object.assign(env,{GUEST_QUICK_V160:'1',GUEST_BROWSE_V164:'1'});
  for(const [i,p] of articles.entries()){
    p.item_id=1;p.category='Protectores silicona';p.title='Silky';
    if(i===0)p.model='A20 / A30';
    if(i===1)p.brand='Motorola';
  }
  let invert=false;
  const db={execute:(query,args)=>{
    if(query.includes('carrito_invitado_ranking_arm')){
      const ids=JSON.parse(args[0]);
      const obj=ids.map((sku,i)=>({sku,unidades:invert?size-i:i+1,centavos:100,verificado:1,continuidad:1,cobertura:1,dispersion:1}));
      return Promise.resolve([obj]);
    }
    return s.db.execute(query,args);
  }};
  const browse=(q={},priced=true)=>s.searchGuestPage(db,s.parseSearch({q:'funda silky',explorar:true,...q}),priced);
  return {...s,browse,reverse:()=>{invert=true}};
}

test('Exploración · el contrato extendido requiere habilitación y valida filtros y diseño',()=>{
  const {parseSearch,data}=sample();
  for(const extra of [{filtroMarca:'Samsung'},{explorar:true,abrir:'cualquiera'},{explorar:true,filtroMarca:''},
    {explorar:true,filtroModelo:'A'.repeat(256)},{explorar:1},{explorar:true,abrir:1},{explorar:true,filtroModelo:'A20\n'}])
    assert.equal(parseSearch({q:'',...extra}),null);
  assert(parseSearch({q:'',explorar:true,filtroModelo:'A20'}));
  data.env.GUEST_BROWSE_V164='0';
  assert.equal(parseSearch({q:'',explorar:true}),null);
  assert(parseSearch({q:''}));
});

test('Exploración · 126 disponibles en un diseño, lista íntegra entre dos páginas y carrito fuera del filtro',async()=>{
  const {browse,sku}=sample();
  const initial=await browse();
  assert.equal(initial.products.length,24);
  assert.equal(initial.browse.designs.length,1);
  assert.equal(initial.browse.designs[0].count,126);
  assert.equal(initial.products[0].sku,sku(126));
  assert(initial.browse.ranked);
  const abrir=initial.browse.designs[0].key;
  const one=await browse({abrir}),two=await browse({abrir,cursor:one.next});
  assert.equal(one.products.length,120);
  assert.equal(two.products.length,6);
  assert.equal(new Set([...one.products,...two.products].map(p=>p.sku)).size,126);
  assert.equal(two.next,null);
  const filter=await browse({filtroMarca:'Samsung',filtroModelo:'A30',seleccion:[sku(2)]},false);
  assert.deepEqual(filter.products.map(p=>p.sku).sort(),[sku(1),sku(30)]);
  assert.deepEqual((await browse({modelo:'A30'})).products.map(p=>p.sku).sort(),[sku(1),sku(30)]);
  assert.deepEqual(filter.picks.map(p=>p.sku),[sku(2)]);
  assert(!JSON.stringify(filter).includes('"cents":'));
  assert.deepEqual(filter.browse.brands,['Motorola','Samsung']);
  assert(!filter.browse.models.includes('A2'));
  assert.equal((await browse({filtroMarca:'Motorola',filtroModelo:'A20'})).browse.total,0);
});

test('Exploración · ante cambios de stock, ranking o filtros el cursor anterior pide recargar',async()=>{
  const {browse,sku,data,StalePage,reverse}=sample();
  const {next:cursor}=await browse();
  assert(cursor);
  await assert.rejects(browse({cursor,filtroModelo:'A20'}),StalePage);
  data.stocks.set(sku(2),0);
  await assert.rejects(browse({cursor}),StalePage);
  const later=await browse();
  assert.equal(later.browse.total,125);
  assert.deepEqual(later.browse.brands,['Samsung']);
  reverse();
  await assert.rejects(browse({cursor:later.next}),StalePage);
});
