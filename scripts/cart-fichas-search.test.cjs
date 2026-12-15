'use strict';
// Fichas inventadas, compartidas por referencia como en el adaptador de lectura del ERP.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buscar,classify}=require('../src/lib/catalogSearch.ts');

function row(id,title,extra={}){
  return Object.freeze({sku:'DEMO'+String(id).padStart(4,'0'),title,category:'Accesorios',
    description:title,model:'Universal',brand:'Genérico',...extra});
}
const shared=Object.freeze(['funda','carcasa','case','protector trasero','cobertor']);
const cover=(id,model,brand='Samsung')=>row(id,'Diseño Espejo',{brand,model,category:'Protectores',
  commercial:'Protector flexible para la parte trasera. Con borde para la cámara.',synonyms:shared});
const sample=Object.freeze([
  cover(1,'A57'),cover(2,'A56'),cover(3,'A57s'),
  row(4,'Stickers',{synonyms:Object.freeze(['Calcomanías','calcos autoadhesivos'])}),
  row(5,'Vidrio de privacidad',{brand:'Samsung',model:'A57',category:'Vidrios',
    commercial:'Permite consultar el teléfono con privacidad.',synonyms:['vidrio antiespía']}),
  row(6,'Popsocket',{synonyms:['agarre para el dedo']}),
  row(7,'Anillo',{commercial:'Permite sujetar el celular con un dedo.'}),
  row(8,'Diseño Azul',{brand:'Samsung',model:'A57',category:'Protectores',
    commercial:'Protección de cámara para el equipo.',synonyms:['protector de cámara','protector de lente']}),
  row(9,'Vidrio templado transparente',{brand:'Samsung',model:'A57',category:'Vidrios'}),
  row(10,'Soporte de mesa',{commercial:'Para mantener el teléfono en posición vertical.'}),
]);
const ids=(q,source=sample,filters={})=>buscar(source,{q,...filters}).productos.map(p=>Number(p.sku.slice(4)));

test('Fichas de ítems y variantes. Siete consultas de aceptación',()=>{
  for(const [q,expected] of [
    ['Funda A57',[1]],['Carcasa A57',[1]],['Case A57',[1]],
    ['Calcos para pegar atrás del celular',[4]],['Calcomanías',[4]],
    ['Vidrio para que no vean mi pantalla',[5]],
    ['Soporte para agarrar el celular con el dedo',[6,7]],
  ])assert.deepEqual(ids(q),expected,q);
});
test('No se inventa un uso por el título ni se impone un resultado sin contenido vigente',()=>{
  const plain=sample.map(({commercial,synonyms,...p})=>p);
  assert.deepEqual(ids('calcomanías',plain),[]);
  assert.deepEqual(ids('soporte para agarrar el celular con el dedo',plain),[]);
  assert.deepEqual(ids('Stickers',plain),[4]);
  assert.deepEqual(ids('soporte mesa',plain),[10]);
  assert.deepEqual(ids('A57',plain),[1,5,8,9]);
});
test('El alias comercial se hereda. No define la marca, el modelo ni el código de una variante',()=>{
  const sharedContent={commercial:'Ejemplo Samsung A57 iPhone 15 Pro. Ver DEMO0199.',synonyms:['funda','A57','Samsung','DEMO0199']};
  const other=[{...cover(2,'A56'),...sharedContent},{...cover(3,'A57s'),...sharedContent},
    {...cover(11,'A57 5G'),...sharedContent},{...cover(12,'15 Pro Max','Apple'),...sharedContent}];
  for(const q of ['Funda A57','Case Samsung A57','iPhone 15 Pro','DEMO0199'])assert.deepEqual(ids(q,other),[],q);
  assert.deepEqual(ids('funda A57 5G',other),[11]);
  assert.deepEqual(ids('case a - 57s',other),[3]);
  assert.deepEqual(ids('Apple 15 Pro Max',other),[12]);
  assert.deepEqual(ids('funda A57',sample,{marca:'Apple'}),[]);
  assert.deepEqual(ids('DEMO0001',sample,{familia:'Vidrios'}),[]);
  assert.deepEqual(ids('demo0002'),[2]);
});
test('Funda, cámara y pantalla mantienen su función sin contaminación por una descripción',()=>{
  assert.equal(classify(sample[7]),'camara');
  assert.equal(classify({...sample[7],title:'Funda con protector de cámara'}),'funda');
  assert.equal(classify(row(20,'Strass',{category:'Vidrios',synonyms:['funda']})),'otro');
  assert.deepEqual(ids('protector de cámara A57'),[8]);
  assert.deepEqual(ids('protector de pantalla A57'),[5,9]);
  assert.deepEqual(ids('PROTECTOR A57',sample,{tipo:'funda'}),[1]);
  assert.deepEqual(buscar(sample,{q:'protector A57'}).aclaracion,['funda','camara','pantalla']);
});
test('Coherencia de términos coloquiales, orden, acentos, descripciones y prefijos',()=>{
  assert.deepEqual(ids('Necesito un cobertor para mi A 57 por favor'),[1]);
  assert.deepEqual(ids('A-57 TRASERO protéctor'),[1]);
  assert.deepEqual(ids('flexible A57'),[1]);
  assert.deepEqual(ids('Calcoman'),[4]);
  assert.deepEqual(ids('Posición Vertical'),[10]);
  assert.deepEqual(ids('para sujetar con los dedos un celu'),[6,7]);
  assert.deepEqual(ids('Funda A5'),[]);
  assert.deepEqual(ids('Funda A57 Plus'),[]);
  assert.deepEqual(ids('calcomanías cristal'),[]);
});
test('Relevancia por título, sinónimo, descripción y prefijo. Empates reproducibles',()=>{
  const terms=[row(11,'Decoración',{commercial:'Incluye brillantina.'}),
    row(12,'Escarcha',{synonyms:['brillantina']}),row(13,'Brillantina'),row(14,'Glitter',{synonyms:['brillantina']}),
    row(15,'Azul',{synonyms:['brillantinas']})];
  assert.deepEqual(ids('brillantina',terms),[13,12,14,11,15]);
  assert.deepEqual(ids('demo0012',terms),[12]);
  assert.deepEqual(ids('',terms),[11,12,13,14,15]);
});
test('La revisión nueva reemplaza términos. No quedan rastros de otra ficha ni de la descripción anterior',()=>{
  const old=cover(17,'A57');
  const update={...old,synonyms:Object.freeze(['protector de cámara'])};
  const other={...old,commercial:'Termina en una textura satinada.'};
  assert.deepEqual(ids('Funda A57',[old]),[17]);
  assert.deepEqual(ids('Funda A57',[update]),[]);
  assert.deepEqual(ids('Protector de lente A57',[update]),[17]);
  assert.deepEqual(ids('satinada',[other]),[17]);
  assert.deepEqual(ids('satinada',[old]),[]);
  assert.deepEqual(ids('flexible',[other]),[]);
  assert.deepEqual(ids('Funda A57',[old]),[17]);
});
test('Un diseño sin sinónimos admite una familia explícita al inicio del texto, pero no un atributo incidental',()=>{
  const base={title:'Diseño coral',category:'Protectores',brand:'Samsung',model:'A57',synonyms:[]};
  const items=['Protector de cámara de cristal','Funda flexible con bordes para cámara',
    'Protección de pantalla laminada','Incluye un paño para la cámara'].map((commercial,i)=>row(i+1,base.title,{...base,commercial}));
  assert.deepEqual(ids('protector de cámara A57',items),[1]);
  assert.deepEqual(ids('carcasa A57',items),[2]);
  assert.deepEqual(ids('protector de pantalla A57',items),[3]);
  assert.deepEqual(ids('funda A57s',items),[]);
});
