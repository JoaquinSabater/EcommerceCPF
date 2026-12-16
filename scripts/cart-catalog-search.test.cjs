'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const ts=require('typescript'),path=require('node:path'),fs=require('node:fs');
function read(name,deps={}){
  const file=path.join(__dirname,'../src/lib',name+'.ts');
  const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  });
  const out={};
  require('node:vm').compileFunction(compiled.outputText,['exports','require','process'])(
    out,k=>{
      if(k in deps)return deps[k];
      if(k==='./guestImages')return read('guestImages');
      if(['node:crypto','node:fs','node:path'].includes(k))return require(k);
      throw Error('Dependencia inesperada '+k);
    },{env:{}}
  );
  return out;
}
const catalog=read('catalogSearch'),index=read('catalogIndex');
const {parseSearch}=read('guestSearch',{
  './catalogSearch':catalog,'./catalogIndex':index,'./guestCatalog':read('guestCatalog')
});
const a={sku:'DEMO0001',title:'Diseño Azul',category:'Vidrios',brand:'Samsung',model:'A57'};
const base={schema:1,version:'ensayo-1',status:'approved',rules:[{...a,kind:'camara'}]};
const buffer=o=>Buffer.from(JSON.stringify(o));
const parse=o=>index.parseIndex(buffer(o),createHash('sha256').update(buffer(o)).digest('hex'));
test('Una clasificación revisada se aplica solo al código e identidad vigentes',()=>{
  const rules=parse(base);
  const products=[a,{...a,sku:'DEMO0002'}].map(p=>rules.apply(p));
  assert.deepEqual(catalog.buscar(products,{q:'protector de lente A57'}).productos.map(p=>p.sku),[a.sku]);
  for(const key of ['brand','title','model','category'])assert.equal(rules.apply({...a,[key]:'Cambio'}).kind,'otro');
  assert.equal(index.catalogIndex().apply(a).kind,undefined);
});
test('No se cargan propuestas, fichas repetidas, huellas distintas o campos comerciales',()=>{
  assert.throws(()=>parse({...base,status:'draft'}));
  assert.throws(()=>parse({...base,rules:[...base.rules,...base.rules]}));
  assert.throws(()=>parse({...base,rules:[{...base.rules[0],cents:200}]}));
  assert.throws(()=>index.parseIndex(buffer(base),'0'.repeat(64)));
});
test('Vidrio ambiguo, SKU exacto y filtros por familia no amplían la compatibilidad',()=>{
  const data=[parse(base).apply(a),{...a,sku:'DEMO0002',title:'Vidrio Templado'},
    {...a,sku:'DEMO0003',category:'Fundas'}];
  assert.deepEqual(catalog.buscar(data,{q:'vidrio A57'}).aclaracion,['camara','pantalla']);
  assert.deepEqual(catalog.buscar(data,{q:'protector A57'}).aclaracion,['funda','camara','pantalla']);
  assert.deepEqual(catalog.buscar(data,{q:'demo0001'}).productos,[data[0]]);
  assert.deepEqual(catalog.buscar(data,{q:'demo0001',familia:'Fundas'}).productos,[]);
  assert.deepEqual(catalog.buscar(data,{q:'funda A57s'}).productos,[]);
});
test('Los modelos y sus sufijos no se deducen del diseño ni del nombre de una familia',()=>{
  const data=['15','15 Pro','15 Pro Max','16','15 Plus','15 Max'].map((model,i)=>({...a,sku:'SAMPLE0'+i,
    category:'Fundas',brand:'Apple',title:'Diseño 15',model}));
  for(const row of data)assert.deepEqual(catalog.buscar(data,{q:'funda iphone '+row.model}).productos,[row]);
  const g=['G8','G8 Power','G8 Power Lite'].map(model=>({...a,category:'Fundas',model}));
  for(const row of g)assert.deepEqual(catalog.buscar(g,{q:'case '+row.model}).productos,[row]);
});
test('Búsqueda paginada solo acepta el contrato, códigos únicos y hasta 250 selecciones',()=>{
  for(const input of [null,[],{q:3},{q:'a'.repeat(121)},{q:'',cents:2},{q:'',cursor:'otro'},
    {q:'',seleccion:[a.sku,a.sku]},{q:'',seleccion:Array.from({length:251},(_,i)=>'PRUEBA0'+i)}]){
    assert.equal(parseSearch(input),null);
  }
  assert.deepEqual(parseSearch({q:'A57'}),{q:'A57',seleccion:[]});
});
test('No se filtran importes ni clasificación al cambiar de página, filtro o versión',async()=>{
  const rows=Array.from({length:53},(_,i)=>({...a,sku:'PRUEBA0'+String(i).padStart(2,'0'),unit_cents:150,step:1}));
  const prices=new Map(rows.map(r=>[r.sku,{cents:150,step:1}]));
  const source=read('guestCatalog');
  let tag='v1',edition='a',limit=0;
  const search=read('guestSearch',{
    './catalogSearch':catalog,'./catalogIndex':{catalogIndex:()=>({edition,apply:p=>({...p,kind:'camara'})})},
    './guestCatalog':{...source,activeList:async()=>({prices,tag,until:Date.now()+10000})}
  });
  const db={execute:async(sql,ids)=>{
    if(sql.includes('ORDER BY'))return [rows];
    limit+=ids.length;
    return [ids.map(sku=>({sku,libre:5}))];
  }};
  const q={q:'',seleccion:[rows[52].sku]};
  const first=await search.searchGuestPage(db,q,false);
  assert.equal(first.products.length,24);assert.equal(limit,26);
  assert.equal(first.picks.length,1);
  assert([...first.products,...first.picks].every(p=>!('cents' in p)&&!('kind' in p)));
  const next={...q,cursor:first.next};
  const second=await search.searchGuestPage(db,next,false);
  assert.equal(new Set([...first.products,...second.products].map(p=>p.sku)).size,48);
  await assert.rejects(search.searchGuestPage(db,{...next,q:'A57'},false),search.StalePage);
  await assert.rejects(search.searchGuestPage(db,next,true),search.StalePage);
  tag='v2';await assert.rejects(search.searchGuestPage(db,next,false),search.StalePage);
  tag='v1';edition='b';await assert.rejects(search.searchGuestPage(db,next,false),search.StalePage);
});
test('Con 1.617 candidatos agotados el stock se consulta en ocho lotes, con un máximo de 400 códigos',async()=>{
  const rows=Array.from({length:1617},(_,i)=>({...a,sku:'DEMO'+String(i).padStart(4,'0'),unit_cents:150,step:1}));
  const prices=new Map(rows.map(r=>[r.sku,{cents:150,step:1}]));
  const search=read('guestSearch',{
    './catalogSearch':catalog,'./catalogIndex':index,
    './guestCatalog':{...read('guestCatalog'),activeList:async()=>({prices,tag:'v1',until:Date.now()+10000})}
  });
  const batches=[];
  const db={execute:async(sql,ids)=>{
    if(sql.includes('ORDER BY'))return [rows];
    batches.push(ids.length);
    return [ids.map(sku=>({sku,libre:0}))];
  }};
  const page=await search.searchGuestPage(db,{q:'',seleccion:[]},false);
  assert.deepEqual(page.products,[]);assert.equal(page.next,null);
  assert.deepEqual(batches,[25,50,100,200,400,400,400,42]);
});
