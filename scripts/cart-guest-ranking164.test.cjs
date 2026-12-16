'use strict';
// Ventas enteramente ficticias. Los códigos solo identifican variantes de prueba.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const ts=require('typescript');
const banco=require('./guest/differences/banco.cjs');
const file=require.resolve('../src/lib/guestRanking164.ts');
const source=ts.transpileModule(readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
});
const mod={};
compileFunction(source.outputText,['require','exports'],{filename:file})(banco().load,mod);
const {rankAvailable,rankByDesign}=mod;
const sku=n=>'SILKY'+String(n).padStart(4,'0');
const ids=out=>out.ordered.map(p=>p.sku);
const sale=n=>({sku:sku(n),unidades:400-n,centavos:String(10000*n),continuidad:1,dispersion:1,cobertura:1,verificado:1});
const item=n=>({sku:sku(n),title:'Silky de prueba',category:'Protectores silicona',brand:'Samsung',model:'A'+n,
  designKey:n%2?'a':'b',description:'Modelo de ensayo',step:1,image:null});
const range=count=>Array.from({length:count},(_,i)=>i+1);
const mock=rows=>({calls:[],async execute(sql,params){this.calls.push([sql,params]);return [rows]}});

test('Catálogo · repite 3 por unidades y 2 por importe, resuelve cruces y no publica métricas',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-01-02T02:59:59.999Z'));
  const rows=range(12).map(sale),available=Object.freeze(range(12).reverse().map(item));
  rows[0].centavos='130000';
  rows[8].cobertura=0;
  rows[11].dispersion='0';
  const db=mock(rows);
  const result=await rankAvailable(db,available);
  assert.deepEqual(ids(result),[1,2,3,12,11,4,5,6,10,9,7,8].map(sku));
  assert.equal(result.ranked,true);
  assert.equal(result.caution,false);
  assert.equal(result.partial,true);
  assert.equal(db.calls.length,1);
  const [[sql,[keys,from,through]]]=db.calls;
  assert.match(sql,/FROM carrito_invitado_ranking_arm/);
  assert.match(sql,/r.desde=\? AND r.hasta=\?/);
  assert.deepEqual(JSON.parse(keys),available.map(p=>p.sku));
  assert.deepEqual([from,through,result.from,result.through],['2025-12-18','2025-12-31','2025-12-18','2025-12-31']);
  assert.doesNotMatch(JSON.stringify(result),/"(centavos|unidades|continuidad|dispersion|cobertura|verificado|amount|spread|units|full)":/);
});

test('Pedido rápido · una lectura y orden 3 + 2 propio en cada diseño',async()=>{
  const rows=range(12).map(sale).reverse(),available=range(12).reverse().map(item);
  const db=mock(rows);
  const result=await rankByDesign(db,available);
  assert.equal(db.calls.length,1);
  assert.deepEqual(ids(result),[1,3,5,11,9,7,2,4,6,12,10,8].map(sku));
  assert.equal(result.caution,false);
  assert.equal(result.partial,false);
  const flat=await rankAvailable(db,available);
  assert.deepEqual(ids(flat),[1,2,3,12,11,4,5,6,10,9,7,8].map(sku));
});

test('Silky · 282 variantes, 10 diseños, sin perder variantes del mismo equipo ni mezclar diseños',async()=>{
  const counts=[100,105,11,23,18,6,1,3,10,5];
  let n=0;
  const available=counts.flatMap((count,i)=>range(count).map(j=>({...item(++n),designKey:String(i),model:'A'+j})));
  const db=mock(range(282).map(sale));
  const out=await rankByDesign(db,available);
  assert.equal(db.calls.length,1);
  assert.equal(out.ordered.length,282);
  assert.deepEqual(ids(out).sort(),range(282).map(sku));
  // En 33 ciclos, los primeros 99 por cantidad y los 66 de mayor importe
  // ya hicieron aparecer los diseños 0 y del 9 al 3. El ciclo 34 abre 1 y 2.
  assert.deepEqual([...new Set(out.ordered.map(p=>p.designKey))],['0','9','8','7','6','5','4','3','1','2']);
  assert.deepEqual(ids(out).slice(0,5),[1,2,3,100,99].map(sku));
  assert.deepEqual(ids(out).slice(100,105),[278,279,280,282,281].map(sku));
  const groups=out.ordered.map(p=>p.designKey).filter((k,i,all)=>!i||all[i-1]!==k);
  assert.equal(groups.length,counts.length);
  for(const [i,count] of counts.entries())assert.equal(out.ordered.filter(p=>p.designKey===String(i)).length,count);
});

test('Catálogo · verificación y continuidad obligatorias, conserva el resto por relevancia',async()=>{
  const changes=[{continuidad:0},{verificado:'0'},{unidades:0},{centavos:'-1'},{dispersion:null},
    {cobertura:2},{centavos:'9999999999999999999'},{unidades:'1.5'}];
  const db=mock([...changes.map((c,i)=>({...sale(i+1),...c})),sale(9),sale(10)]);
  const available=range(11).reverse().map(item);
  const result=await rankAvailable(db,available);
  assert.deepEqual(ids(result),[5,9,10,11,8,7,6,4,3,2,1].map(sku));
  assert.equal(result.ranked,true);
  assert.equal(result.partial,false);
  assert.equal(result.caution,false);
});

test('Catálogo y diseños · el ERP puede omitir la dispersión sin modificar los empates',async()=>{
  const available=range(6).reverse().map(n=>({...item(n),designKey:'uno'}));
  const rows=range(6).map(n=>({...sale(n),unidades:20,centavos:1500,
    dispersion:[0,null,'0',undefined,1,'1'][n-1]}));
  for(const evaluate of [rankAvailable,rankByDesign]){
    const db=mock(rows);
    const out=await evaluate(db,available);
    assert.doesNotMatch(db.calls[0][0],/dispersion/i);
    assert.equal(out.ranked,true);
    assert.deepEqual(ids(out),range(6).map(sku));
    assert.equal(out.caution,false);
    assert.equal(out.partial,false);
  }
});

test('Catálogo · ausencia, duplicación y falla conservan la relevancia sin inventar ranking',async()=>{
  const available=[item(3),item(2),item(1)];
  for(const db of [mock([]),mock([sale(1),sale(2),sale(1)]),mock([sale(2),sale(4)]),
    mock([{...sale(1),continuidad:0}]),{execute:async()=>{throw Error('Vista ausente')}}]){
    for(const evaluate of [rankAvailable,rankByDesign]){
      const out=await evaluate(db,available);
      assert.deepEqual(out.ordered,available);
      assert.equal(out.ranked,false);
      assert.equal(out.caution,false);
      assert.equal(out.partial,false);
    }
  }
  const db=mock([sale(1)]);
  assert.deepEqual(ids(await rankAvailable(db,[...available,item(1)])),available.map(p=>p.sku));
  assert.deepEqual(ids(await rankAvailable(db,[])),[]);
  assert.equal(db.calls.length,0);
});

test('Catálogo · cambio de día durante la lectura descarta la clasificación anterior',async t=>{
  let now=Date.parse('2026-01-02T02:59:59.999Z');
  t.mock.method(Date,'now',()=>now);
  const out=await rankByDesign({execute:async()=>{now++;return [[sale(1),sale(2)]]}},[item(2),item(1)]);
  assert.equal(out.ranked,false);
  assert.equal(out.through,'2026-01-01');
  assert.deepEqual(ids(out),[sku(2),sku(1)]);
});
