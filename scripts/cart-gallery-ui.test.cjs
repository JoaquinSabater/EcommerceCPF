'use strict';
// Datos ficticios. Render real para el texto y simulación de punteros para los gestos.
// El foco, la retención del catálogo y las descargas se contrastan aparte en navegador.
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const filename=path.join(__dirname,'../src/app/invitado/GuestGallery.tsx');
const {outputText}=ts.transpileModule(fs.readFileSync(filename,'utf8'),{
  fileName:filename,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
    jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}
});
function load(react){
  const out={};
  require('node:vm').compileFunction(outputText,['exports','require','HTMLInputElement'],{filename})(
    out,name=>{
      if(name==='react')return react;
      if(name==='./guestGallery.module.css')return {};
      if(name==='lucide-react'||name==='react/jsx-runtime')return require(name);
      throw Error('Dependencia no prevista '+name);
    },class Input{});
  return out.default;
}
const photos=Array.from({length:4},(_,i)=>'https://media.invalid/c_limit,w_1600/ensayo'+i+'.jpg');
const product={sku:'TEST0001',title:'Funda de ensayo',brand:'Marca',model:'A57',
  category:'Fundas',step:10,description:'Funda de ensayo Marca A57',images:photos};
test('El detalle preserva el texto sin interpretar HTML, no inventa precio ni requiere fotos',()=>{
  const Gallery=load(React);
  const html=renderToStaticMarkup(React.createElement(Gallery,{
    product:{...product,commercial:'<b>Texto de ficha</b>',images:[]}
  }));
  assert.match(html,/&lt;b&gt;Texto de ficha&lt;\/b&gt;/);
  assert.doesNotMatch(html,/<b>|<img|USD|Foto siguiente/);
  for(const label of ['A57','TEST0001','De a 10','Sin foto disponible','Precio al ingresar'])assert(html.includes(label));
});
function simulate(images=photos){
  let cursor=0;
  const values=[];
  const Gallery=load({
    useLayoutEffect(){},
    useState(init){
      const slot=cursor++;
      if(!(slot in values))values[slot]=init;
      return [values[slot],v=>{values[slot]=typeof v==='function'?v(values[slot]):v}];
    },
    useRef(init){return values[cursor++]??={current:init}}
  });
  const frame={clientWidth:300,clientHeight:300,setPointerCapture(){},
    getBoundingClientRect:()=>({left:0,top:0,width:300,height:300})};
  function nodes(node){
    if(Array.isArray(node))return node.flatMap(nodes);
    if(!node?.props)return [];
    return [node.props,...nodes(node.props.children)];
  }
  const render=()=>{
    cursor=0;
    const all=nodes(Gallery({product:{...product,images},price:'USD 1,00'}));
    const stage=all.find(n=>n.onPointerDown);
    if(stage)stage.ref.current=frame;
    return {all,stage,photo:all.find(n=>n['data-main-photo']!==undefined)};
  };
  const click=name=>render().all.find(n=>n['aria-label']===name).onClick();
  const pointer=(event,id,x,y=150)=>render().stage['onPointer'+event]({
    button:0,currentTarget:frame,pointerId:id,clientX:x,clientY:y,type:'pointer'+event.toLowerCase()
  });
  return {render,click,pointer};
}
test('De una a cuatro fotos. Una sola en alta, miniaturas reducidas y flechas circulares',()=>{
  for(let i=1;i<=4;i++){
    const {render,click}=simulate(photos.slice(0,i));
    assert.equal(render().photo.src,photos[0]);
    assert.equal(render().all.filter(n=>n.src?.includes('w_1600/')).length,1);
    assert.equal(render().all.filter(n=>n.src?.includes('w_160/')).length,i===1?0:i);
    if(i===1)continue;
    click('Foto anterior');assert.equal(render().photo.src,photos[i-1]);
    click('Foto siguiente');assert.equal(render().photo.src,photos[0]);
    click('Ver foto 2');assert.equal(render().photo.src,photos[1]);
    render().all[0].onKeyDown({key:'ArrowLeft',preventDefault(){}});
    assert.equal(render().photo.src,photos[0]);
  }
});
test('Los gestos horizontales cambian de foto y el zoom de dos dedos no cambia de SKU ni de foto',()=>{
  const {render,pointer,click}=simulate();
  pointer('Down',1,250);pointer('Up',1,110);
  assert.equal(render().photo.src,photos[1]);
  pointer('Down',1,100);pointer('Down',2,200);pointer('Move',2,300);
  assert.equal(render().photo['data-zoom'],2);
  pointer('Up',2,300);pointer('Move',1,5);pointer('Up',1,5);
  assert.equal(render().photo.src,photos[1]);
  click('Restablecer zoom');click('Ampliar foto');
  assert.equal(render().photo['data-zoom'],1.5);
  click('Reducir foto');assert.equal(render().photo['data-zoom'],1);
  pointer('Down',3,140);pointer('Cancel',3,260);
  assert.equal(render().photo.src,photos[1]);
  pointer('Down',4,110);pointer('Up',4,240);
  assert.equal(render().photo.src,photos[0]);
});
test('Una imagen fallida cede a la siguiente sin inventar destinos externos',()=>{
  const {render}=simulate(photos.slice(0,2));
  render().photo.onError();assert.equal(render().photo.src,photos[1]);
  render().photo.onError();assert.equal(render().photo,undefined);
  assert.equal(render().all.filter(n=>n.src).length,0);
});
