'use strict';
// Componentes del selector con datos ficticios. Simula hooks y transportes sin montar la tienda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {compileFunction} = require('node:vm');
const folder = 'components/DetalleProducto/';
const children = 'ModelosSelectorComponents/';

function component(file, deps = {}) {
  const filename = path.join(__dirname, '../src', file);
  const {outputText} = ts.transpileModule(fs.readFileSync(filename,'utf8'), {
    fileName:filename, compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
      jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}
  });
  const out={};
  compileFunction(outputText, ['exports','require','fetch','console'],{filename})(
    out, k => {
      if (k==='react/jsx-runtime') return require(k);
      if (k in deps) return deps[k];
      if (k.startsWith('./')) return k;
      throw Error('Dependencia de prueba inesperada '+k);
    },deps.fetch,{log(){},warn(){},error(e){throw Error(e)}}
  );
  return out;
}
const utils=component(folder+children+'ModelosUtils.ts');
const selected=component(folder+children+'ModelosSeleccionados.tsx',{'./ModelosUtils':utils}).default;
const quantity=component('lib/quantityRules.ts');

async function mount() {
  const calls=[],state=[],effects=[];
  let pos=0,first=true;
  const react={
    useState(initial) {
      const n=pos++;
      if(first)state[n]=initial;
      return [state[n],v=>{state[n]=typeof v==='function'?v(state[n]):v}];
    },
    useEffect(f){if(first)effects.push(f)}
  };
  const rows=['DEMO0001','DEMO0002','DEMO0003'].map((codigo_interno,i)=>({
    codigo_interno,modelo:'A57',marca_nombre:'Samsung',stock_real:i===2?0:25,precio_venta:i+1,de_a_10:i===1?1:0
  }));
  const selector=component(folder+'ModelosSelector.tsx',{
    react, '@/lib/quantityRules':quantity, ['./'+children+'ModelosUtils']:utils,
    '@/components/CartContext':{useCart:()=>({addToCart:(...a)=>calls.push(a)})},
    '@/hooks/useAuth':{useAuth:()=>({esCategoriaExcluida:()=>false,isDistribuidor:()=>false,getPrecioConDescuento:n=>n})},
    '@/lib/swal':{showSuccess(){}},
    fetch:async url=>({ok:true,json:async()=>url.includes('articulosPorSubcategoria')
      ?{articulos:rows}:url.includes('recomendaciones')?{recomendaciones:[]}:{dolar:1}})
  }).default;
  const render=()=>{
    pos=0;
    const tree=selector({subcategoriaId:1,itemId:7,sugerenciaActual:'prueba'});
    first=false;
    const child=name=>tree.props.children.find(c=>c?.type==='./'+children+name).props;
    return {busca:child('ModelosBuscador'),lista:child('ModelosListbox'),elegidos:child('ModelosSeleccionados')};
  };
  render();
  effects.forEach(e=>e());
  await new Promise(resolve=>setImmediate(resolve));
  const agregar=()=>{
    render().busca.onSearchSelect(render().lista.modelosFiltrados[0]);
    const click=render().lista.onAddModelo;
    click();click(); // Doble clic en una misma selección.
  };
  return {render,agregar,calls};
}
function botones(n) {
  if(Array.isArray(n))return n.flatMap(botones);
  if(!n?.props)return [];
  return n.type==='button'?[n.props]:botones(n.props.children);
}
test('Seleccionar y quitar una variante no descarta otra de la misma marca y modelo',async()=>{
  const {render,agregar}=await mount();
  const visibles=()=>render().lista.modelosFiltrados.map(m=>m.codigo_interno);
  assert.deepEqual(visibles(),['DEMO0001','DEMO0002']);
  render().busca.setSearchTerm(' demo0002 ');
  assert.deepEqual(visibles(),['DEMO0002']);
  render().busca.setSearchTerm('');
  agregar();
  assert.deepEqual(visibles(),['DEMO0002']);
  agregar();
  assert.deepEqual(visibles(),[]);
  const boton=botones(selected(render().elegidos)).find(x=>x['aria-label']?.includes('DEMO0001'));
  assert.ok(boton);boton.onClick();
  assert.deepEqual(visibles(),['DEMO0001']);
  assert.deepEqual(render().elegidos.seleccionados.map(s=>[s.articulo.codigo_interno,s.cantidad]),[['DEMO0002',10]]);
});
test('El carrito recibe códigos, precios, cantidades y sugerencias propios sin modificar el nombre',async()=>{
  const {render,agregar,calls}=await mount();
  agregar();agregar();
  render().elegidos.onAddToCart();
  assert.deepEqual(calls.map(([a,n,c,s])=>[a.codigo_interno,a.precio_venta,a.modelo,n,c,s]),[
    ['DEMO0001',1,'A57','A57',1,'prueba'],['DEMO0002',2,'A57','A57',10,'prueba']
  ]);
  assert.equal(render().elegidos.seleccionados.length,0);
});
