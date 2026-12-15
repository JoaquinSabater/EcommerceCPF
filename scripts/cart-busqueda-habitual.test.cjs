'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {compileFunction} = require('node:vm');

function component(file, deps = {}) {
  const filename = path.join(__dirname, '../src', file);
  const {outputText} = ts.transpileModule(fs.readFileSync(filename,'utf8'), {
    fileName:filename, compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  });
  const out={};
  compileFunction(outputText, ['exports','require','console'],{filename})(out,k=>{
    if(k in deps)return deps[k];
    throw Error('Dependencia de prueba inesperada '+k);
  },{log(){},warn(){},error(e){throw Error(e)}});
  return out;
}

// El adaptador devuelve filas sintéticas. La ejecución SQL sobre una réplica se verifica aparte.
function ruta(lista) {
  const consultas=[];
  const db={query:async(sql,params)=>{
    consultas.push({sql,params});
    return [lista];
  }};
  const {GET}=component('app/api/search/route.ts',{
    'next/server':{NextResponse:Response},'@/data/mysql':{db},
    '@/lib/catalogIndex':{catalogIndex:()=>({apply:p=>p})},
    '@/lib/catalogSearch':component('lib/catalogSearch.ts'),
    '@/lib/rate-limit':{getRateLimiter:()=>({check:()=>({allowed:true})}),RateLimitConfigs:{search:{}}}
  });
  const solicitar=async(q,flag)=>{
    const anterior=process.env.GUEST_SEARCH_V151;
    try{
      if(flag)process.env.GUEST_SEARCH_V151='1';else delete process.env.GUEST_SEARCH_V151;
      const respuesta=await GET({url:'https://tienda.invalid/api/search?q='+encodeURIComponent(q),
        cookies:{get:()=>undefined},headers:new Headers()});
      assert.equal(respuesta.status,200);
      const {sql,params}=consultas.at(-1);
      assert.equal((sql.match(/\?/g)||[]).length,params.length);
      assert.match(sql,/i\.disponible = 1/);
      assert.match(sql,/d\.contenido_especial = 0 OR d\.contenido_especial IS NULL/);
      assert.match(sql,/HAVING stock_real > 0/);
      return {sql,params,data:await respuesta.json()};
    }finally{
      if(anterior===undefined)delete process.env.GUEST_SEARCH_V151;
      else process.env.GUEST_SEARCH_V151=anterior;
    }
  };
  return solicitar;
}

test('La búsqueda previa conserva los textos libres, los códigos y las consultas ambiguas',async()=>{
  const lista=[{codigo_interno:'DEMO9999',item:'Funda de ensayo',marca_nombre:'Samsung',modelo:'A57'}];
  const solicitar=ruta(lista);
  for(const [q,activo] of [['funda A57',false],['DEMO9999',true],['protector A57',true],['cable USB',true],['funda A57 Pro',true]]){
    const {sql,data}=await solicitar(q,activo);
    assert.doesNotMatch(sql,/categoria_busqueda|JOIN subcategorias/);
    assert.deepEqual(data.results,lista);
  }
});
test('Consultas explícitas por modelo respetan visibilidad, cantidad y formato de la tienda',async()=>{
  const base={codigo_interno:'DEMO0001',modelo:'A57',marca_nombre:'Samsung',item:'Diseño 74',
    stock_real:9,de_a_10:0,precio_venta:'2.25',categoria_busqueda:'Protectores Silicona'};
  const solicitar=ruta([
    base,
    {...base,codigo_interno:'DEMO0002',categoria_busqueda:'Vidrios',item:'Vidrio para cámara Strass'},
    {...base,codigo_interno:'DEMO0003',categoria_busqueda:'Vidrios',item:'Vidrio Templado'},
    {...base,codigo_interno:'DEMO0004',de_a_10:1},
    {...base,codigo_interno:'DEMO0005',categoria_busqueda:null},
  ]);
  for(const [q,sku] of [['case A-57','DEMO0001'],['carcasa A 57','DEMO0001'],['funda A57','DEMO0001'],
    ['protector de cámara A57','DEMO0002'],['protector de pantalla A57','DEMO0003']]){
    const {sql,params,data}=await solicitar(q,true);
    assert.match(sql,/s\.categoria_principal_id/);
    assert.match(sql,/UPPER\(a\.modelo\) IN \(\?, \?, \?\)/);
    assert.match(sql,/COALESCE\(d\.contenido_especial, 0\) = 0/);
    assert.deepEqual(params.filter(p=>!p.includes('%')),['A57','A-57','A 57']);
    assert.equal(data.total,2);
    assert.deepEqual(data.results.map(a=>a.codigo_interno),[sku,'DEMO0005']);
    assert(data.results.every(a=>a.precio_venta==='2.25'&&!('categoria_busqueda' in a)));
  }
});
