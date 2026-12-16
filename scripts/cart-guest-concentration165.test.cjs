'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const ts=require('typescript'),{readFileSync}=require('node:fs'),{compileFunction}=require('node:vm');
function component(name){
  const filename=require.resolve(name==='guestAlphabet'?'../src/lib/guestAlphabet.ts':'../src/app/invitado/'+name+'.tsx');
  const {outputText}=ts.transpileModule(readFileSync(filename,'utf8'),{fileName:filename,
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
      jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
  const out={};
  compileFunction(outputText,['exports','require'],{filename})(out,key=>{
    if(['react','react/jsx-runtime','lucide-react'].includes(key))return require(key);
    if(key==='@/lib/guestAlphabet')return component('guestAlphabet');
    if(key.endsWith('.css')||key==='./QuickList'||key==='./GuestMoney')return {};
    throw Error('Dependencia inesperada '+key);
  });
  return out;
}

test('1.6.5 · aun con una respuesta vieja, se conserva la cobertura sin alertas de concentración',t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-16T16:00:00Z'));
  const {BrowseSummary}=component('DesignBrowser'),{QuickAdvice}=component('QuickAdvice');
  const item={sku:'SILKY-PRUEBA',step:1,category:'Fundas',description:'Silky de ensayo',brand:'Marca',model:'A20'};
  const old={from:'2026-12-02',through:'2026-12-15',caution:true,partial:true};
  const summary=renderToStaticMarkup(React.createElement(BrowseSummary,{
    shown:1,grouped:false,info:{...old,ranked:true,total:1,designs:[{count:1}]}
  }));
  const advice=renderToStaticMarkup(React.createElement(QuickAdvice,{
    catalog:new Map([[item.sku,item]]),lines:[],data:{...old,top:[item],more:[],alternatives:[],family:'Fundas'}
  }));
  assert.match(summary,/Orden comercial/);
  assert.match(advice,/SILKY-PRUEBA/);
  for(const html of [summary,advice]){
    assert.match(html,/disponibilidad/i);
    assert.doesNotMatch(html,/concentrad|pocos compradores|pocas unidades/i);
  }
});
