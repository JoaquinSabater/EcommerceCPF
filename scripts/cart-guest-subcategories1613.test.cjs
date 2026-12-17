'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compareCategory,compareDesign,designsByCategory}=require('./guest/differences/banco.cjs')().load('./guestAlphabet');

test('1.6.13 · el índice y el selector coinciden sin alterar el orden comercial',()=>{
  const source=Object.freeze([
    ['Vidrios','Claro',100],['Fundas','Diseño 2 - Sol 10',9],
    ['Fundas','Diseño 27 - Sol 2',5],['Álbumes','Zeta',1],
    ['Fundas','Diseño 4 - Claro',70],['Fundas','Diseño 3 - Claro',2]
  ].map(([category,title,count],i)=>Object.freeze({category,title,count,key:String(i)})));
  const index=designsByCategory(source);
  assert.deepEqual([...index.keys()],['Álbumes','Fundas','Vidrios']);
  assert.deepEqual([...index.values()].map(ds=>ds.length),[1,4,1]);
  const keys=rows=>rows.map(d=>d.key);
  const order=keys([...index.values()].flat());
  assert.deepEqual(order,['3','5','4','2','1','0']);
  assert.deepEqual(order,keys([...source].sort(compareDesign)));
  assert.deepEqual(keys(source),['0','1','2','3','4','5']);
  assert.equal(designsByCategory([]).size,0);
});

test('1.6.13 · cada etiqueta de filtro conserva su identidad aunque coincida al ordenar sin acentos',()=>{
  const labels=['Línea 10','Línea 2','Linea 2','LÍNEA 2'];
  const rows=labels.flatMap(category=>['Zeta','Azul'].map(title=>({category,title,key:category+title})));
  const index=designsByCategory(rows);
  assert.equal(index.size,4);
  assert.deepEqual([...index.keys()],[...labels].sort(compareCategory));
  assert.equal([...index.keys()].at(-1),'Línea 10');
  for(const [label,items] of index){
    assert.deepEqual(items.map(d=>d.title),['Azul','Zeta']);
    assert(items.every(d=>d.category===label));
  }
  assert.deepEqual([...index.values()].flat(),rows.slice().reverse().sort(compareDesign));
});
