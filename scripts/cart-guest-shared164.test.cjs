'use strict';
// 1.6.4 · Artículos ficticios. Cada compatibilidad procede de la variante.
const test=require('node:test'),assert=require('node:assert/strict');
const {buscar,modelOptions}=require('../src/lib/catalogSearch.ts');
const phone=(model,n,brand='Samsung')=>Object.freeze({
  sku:'SAMPLE'+String(n).padStart(3,'0'),title:'Protector Diseño 74 - Silky 2.0',
  category:'Protectores silicona',description:'Funda de prueba',model,brand,
  commercial:'Ficha del diseño. Ejemplo A30.',synonyms:['A20','Funda','Samsung']});
const rows=['A20/A30','A20/ A30','A20s','A20 5G','A30s','A20/A30s','A20s/A30'].map((m,i)=>phone(m,i));
const search=(q,source=rows,filters={})=>buscar(source,{q,...filters},true).productos;
const byModel=(term,source)=>search('funda silky '+term,source).map(p=>p.model);

test('Silky · un SKU por fila con o sin espacios y búsqueda por cualquiera de sus modelos',()=>{
  assert.deepEqual(byModel('A20'),['A20/A30','A20/ A30','A20/A30s']);
  assert.deepEqual(byModel('A30'),['A20/A30','A20/ A30','A20s/A30']);
  for(const modelo of ['A20','A30']){
    assert.deepEqual(search('funda silky',rows,{modelo}),search('funda silky '+modelo));
    assert.deepEqual(buscar(rows.slice(0,2),{q:'funda silky',modelo}).productos,[]);
  }
  for(const text of ['A20 / A30','Samsung A20/A30','Galaxy A 20 / A 30']){
    assert.deepEqual(byModel(text),['A20/A30','A20/ A30'],text);
  }
  const selected=search('funda silky',rows,{marca:'Samsung'});
  assert.equal(new Set(selected.map(p=>p.sku)).size,rows.length);
  assert.equal(search('sample000')[0],rows[0]);
  assert.equal(search('funda silky A20')[0],rows[0]);
  assert.deepEqual(search('funda silky A20',rows,{marca:'Motorola'}),[]);
  assert.deepEqual(byModel('Motorola A20'),[]);
  assert.deepEqual(search('funda silky A30',rows,{familia:'Vidrios'}),[]);
  assert.deepEqual(byModel('A2'),[]);
  assert.deepEqual(byModel('A20s'),['A20s','A20s/A30']);
  assert.deepEqual(byModel('A30s'),['A30s','A20/A30s']);
  assert.deepEqual(byModel('A20 5G'),['A20 5G']);
  assert.deepEqual(byModel('A20 4G'),[]);
});

test('Cada componente conserva sus sufijos y su tecnología, sin mezclarlos con los del vecino',()=>{
  const other=['S25/S24 ULTRA','S25+/S24','A53 4G/A54 5G','G8 Power/G8 Power Lite'].map((m,i)=>phone(m,i));
  for(const [query,expected] of [['S25',0],['S24 Ultra',0],['S25 Plus',1],['S24',1],
    ['A53 4G',2],['A54 5G',2],['G8 Power',3],['G8 Power Lite',3]]){
    assert.deepEqual(byModel(query,other),[other[expected].model],query);
  }
  for(const query of ['S25 Ultra','S24+','A53 5G','A54 4G','A53','A54','G8','G8 Lite']){
    assert.deepEqual(byModel(query,other),[],query);
  }
  const apple=[phone('13/14 Pro Max',5,'Apple')];
  for(const q of ['13','iPhone 13','Apple 14 pro max'])assert.deepEqual(search('funda '+q,apple),apple);
  for(const q of ['14','iPhone 14','Apple 13 pro max'])assert.deepEqual(search('funda '+q,apple),[]);
});

test('Sólo nombres completos para los filtros. Los rótulos ambiguos quedan íntegros',()=>{
  assert.deepEqual(modelOptions(' A20 / A30 | A50s; A40, A10 '),['A20','A30','A50s','A40','A10']);
  assert.deepEqual(modelOptions('S25+ / S25 Ultra'),['S25+','S25 Ultra']);
  assert.deepEqual(modelOptions('iPhone 13/14 Pro Max'),['iPhone 13','14 Pro Max']);
  for(const model of ['A20/30','A20/','A20//A30','A20/ A20','S25/Ultra','A53 4G/5G',
    'A20/Universal','A20/Samsung','A20/Sin datos','Samsung A20 / Motorola G50','1.8/2.0','A30s']){
    assert.deepEqual(modelOptions(' '+model+' '),[model],model);
  }
  const ambiguous=[phone('A20/30',1),phone('A53 4G/5G',2)];
  for(const text of ['A20','A30','A53 4G','A53 5G'])assert.deepEqual(byModel(text,ambiguous),[]);
  assert.deepEqual(byModel('A53 4G/5G',ambiguous),['A53 4G/5G']);
});

test('Sin habilitar búsqueda compartida se conserva el contrato de la tienda anterior',()=>{
  const one=rows.slice(0,1);
  assert.deepEqual(buscar(one,{q:'funda silky A20'}).productos,[]);
  assert.deepEqual(buscar(one,{q:'funda silky A20/A30'}).productos,one);
});
