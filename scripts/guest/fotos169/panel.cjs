'use strict';
// node scripts/guest/fotos169/panel.cjs [--compilar]
// Todos los destinos están simulados en el navegador. Sin correo, usuarios ni imágenes reales.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomBytes}=require('node:crypto');
const path=require('node:path');
const {Script,compileFunction}=require('node:vm');
const ts=require('typescript');
const read=file=>readFileSync(file,'utf8');
const origin='https://panel.invalid',base=path.resolve(__dirname,'../../..');
const item={id:123,nombre:'Funda de silicona de prueba'};
const trace=text=>console.log('PASS · Panel de fotos 1.6.9 · '+text);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const page='./PhotoWorkspace',editor='@/components/AdminComponents/AdminPhotos167';
const flags={NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1',NEXT_PUBLIC_PHOTOS_STAFF_V169:'1'};
function compile(name){
  const fileName=path.join(base,'src',name+'.tsx');
  const js=ts.transpileModule(read(fileName),{fileName,reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true
  }});
  assert.equal(js.diagnostics?.length??0,0,'Error al compilar '+name);
  return js.outputText;
}

function build(){
  const route=compileFunction(compile('app/fotos/page'),['exports','require','process']);
  const modules={'next/navigation':{notFound(){throw new Error('404')}},'react/jsx-runtime':{jsx:fn=>fn()},
    [page]:()=>true};
  for(const a of ['0','1'])for(const b of ['0','1']){
    const out={};
    route(out,k=>modules[k],{env:{NEXT_PUBLIC_ADMIN_PHOTOS_V167:a,NEXT_PUBLIC_PHOTOS_STAFF_V169:b}});
    if(a==='1'&&b==='1')assert.equal(out.default(),true);
    else assert.throws(()=>out.default(),/404/);
  }
  const production=(lib,name=lib)=>{
    const entry=require.resolve(lib,{paths:[path.dirname(require.resolve('react-dom/client'))]});
    return read(path.join(path.dirname(entry),'cjs',name+'.production.js'));
  };
  const cls=text=>'module.exports='+JSON.stringify(Object.fromEntries(
    [...text.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(m=>[m[1],m[1]])));
  const panelCSS=read(path.join(base,'src/app/fotos/workspace.module.css'));
  const photoCSS=read(path.join(base,'src/components/AdminComponents/adminPhotos167.module.css'));
  const files={
    react:production('react'),'react/jsx-runtime':production('react','react-jsx-runtime'),
    'react-dom':production('react-dom'),'react-dom/client':production('react-dom','react-dom-client'),
    scheduler:production('scheduler'),'lucide-react':read(require.resolve('lucide-react')),
    './workspace.module.css':cls(panelCSS),'./adminPhotos167.module.css':cls(photoCSS),
    [editor]:compile('components/AdminComponents/AdminPhotos167'),[page]:compile('app/fotos/PhotoWorkspace')
  };
  const body=Object.entries(files).map(([id,code])=>
    JSON.stringify(id)+':function(require,module,exports){\n'+code+'\n}').join(',\n');
  const bundle='(()=>{const process={env:'+JSON.stringify(flags)+'};'+
    'const modules={'+body+'},cache={};function load(id){if(!cache[id]){if(!modules[id])throw Error("Módulo faltante "+id);'+
    'const mod=cache[id]={exports:{}};modules[id](load,mod,mod.exports)}return cache[id].exports}'+
    'load("react-dom/client").createRoot(document.querySelector("#panel")).render(load("react").createElement(load("./PhotoWorkspace").default))})();';
  new Script(bundle);
  const css=read(require.resolve('tailwindcss/preflight.css'))+'\n'+photoCSS+'\n'+panelCSS;
  return {bundle,css};
}

async function exercise(browser,{bundle,css}){
  const ctx=await browser.newContext({viewport:{width:375,height:844},serviceWorkers:'block',locale:'es-AR'});
  const errors=[],calls=[];
  const login='foto.ensayo',code=randomBytes(24).toString('hex'),password=randomBytes(12).toString('hex');
  const photos={cover:null,photo:null,photo2:null,photo3:null,photo4:null};
  const image=origin+'/vista.png';
  let active=false,activated=false,failLogout=false;
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=req.url(),method=req.method();
    if(url===origin+'/fotos'&&method==='GET')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><div id="panel"></div></html>'});
    if(url===origin+'/logo_orange_on_transparent.png')return route.fulfill({contentType:'image/png',
      body:readFileSync(path.join(base,'public/logo_orange_on_transparent.png'))});
    if(url===image&&method==='GET')return route.fulfill({contentType:'image/png',body:png});
    const endpoint=new URL(url).pathname;
    const deny=()=>route.fulfill({status:401,json:{error:'Sesión requerida'}});
    calls.push(method+' '+endpoint);
    if(url===origin+'/api/fotos/sesion'){
      if(method==='POST'){
        const data=req.postDataJSON();
        if(data.action==='logout'){
          if(failLogout)return route.abort();
          active=false;
        }else if(data.action==='activate'&&!activated&&data.login===login&&data.code===code&&data.password===password){
          activated=true;active=true;
        }else if(data.action==='login'&&activated&&data.login===login&&data.password===password){
          active=true;
        }else return deny();
      }
      return route.fulfill({json:{active}});
    }
    if(endpoint==='/api/fotos/items'&&method==='GET'){
      if(!active)return deny();
      const query=new URL(url).searchParams.get('q');
      const items=['#123','funda'].includes(query)?[item]:[];
      return route.fulfill({json:{items,more:query==='funda'}});
    }
    if(url===origin+'/api/fotos/imagen?id=123'){
      if(!active)return deny();
      if(method==='POST'){
        if(!/^multipart\/form-data;\s*boundary=/i.test(req.headers()['content-type']??''))errors.push('Falta el formulario de foto');
        photos.cover=image;
      }
      return route.fulfill({json:{itemId:item.id,version:(photos.cover?'d':'a').repeat(64),photos}});
    }
    errors.push('Solicitud inesperada '+method+' '+endpoint);
    return route.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>errors.push(e.message));
  const button=name=>p.getByRole('button',{name,exact:true});
  const input=name=>p.locator('input[name="'+name+'"]');
  const checkWidth=async width=>{
    await p.setViewportSize({width,height:844});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Desborde a '+width+' px');
  };
  const credentials=async()=>{
    await input('login').fill(login);
    await input('password').fill(password);
  };
  const search=async text=>{
    await input('query').fill(text);
    await button('Buscar').click();
  };
  const row=p.getByRole('button',{name:/Funda de silicona/});
  const modal=p.locator('dialog[open]');
  try{
    await p.goto(origin+'/fotos');
    await p.addStyleTag({content:css});
    await p.addScriptTag({content:bundle});
    await button('Activar mi cuenta').click();
    assert.equal(await input('query').count(),0);
    await checkWidth(320);
    await credentials();
    await input('code').fill(code);
    await input('repeat').fill('confirmacion-distinta');
    await button('Activar e ingresar').click();
    await p.getByRole('alert').filter({hasText:/no coinciden/}).waitFor();
    assert.deepEqual(calls,['GET /api/fotos/sesion']);
    await input('repeat').fill(password);
    await button('Activar e ingresar').click();
    await input('query').waitFor();
    assert(active&&activated);
    trace('Primera activación y coincidencia de contraseña. Sin artículos antes del ingreso.');
    await search('#0');
    await p.getByRole('alert').filter({hasText:/ID completo/}).waitFor();
    await search('ausente');
    await p.getByText(/Sin resultados/).waitFor();
    await search('funda');
    await p.getByText(/más coincidencias/).waitFor();
    await search('#123');
    await row.waitFor();
    for(const w of [320,390,1200])await checkWidth(w);
    assert.equal(await p.locator('a').count(),0);
    assert.equal(calls.filter(c=>c.endsWith('/items')).length,3);
    trace('Búsqueda por nombre e ID, búsqueda vacía, sin controles comerciales y sin desbordes en 320, 390 y 1200 px.');
    await row.click();
    await modal.locator('[data-photo-slot=cover]').waitFor();
    assert.equal(await modal.locator('[data-photo-slot]').count(),5);
    await modal.locator('input[type=file]').setInputFiles({name:'portada.png',mimeType:'image/png',buffer:png});
    await button('Guardar foto').click();
    await modal.getByRole('status').filter({hasText:/Foto guardada en Portada/}).waitFor();
    assert.equal(calls.filter(c=>c==='POST /api/fotos/imagen').length,1);
    active=false;
    await button('Volver a consultar').click();
    await button('Ingresar').waitFor();
    assert.equal(await modal.count(),0);
    assert.equal(await row.count(),0);
    trace('Cinco posiciones y carga de portada por la ruta exclusiva. Cierre del editor al vencer la sesión.');
    await credentials();
    await button('Ingresar').click();
    await search('#123');
    await row.waitFor();
    failLogout=true;
    await button('Cerrar sesión').click();
    await p.getByRole('alert').filter({hasText:/cierre de sesión/}).waitFor();
    assert.equal(await row.count(),0);
    failLogout=false;
    await button('Reintentar').click();
    await button('Ingresar').waitFor();
    assert(!active);
    assert.equal(p.url(),origin+'/fotos');
    assert(await p.evaluate(()=>sessionStorage.length===0&&localStorage.length===0));
    assert.deepEqual(errors,[]);
    trace('Reingreso y salida con respuesta perdida. Sin credenciales en URL ni almacenamiento web.');
  }catch(error){
    console.error(calls,errors);
    throw error;
  }finally{await ctx.close()}
}

async function main(){
  const built=build();
  trace('Activación conjunta de las opciones y compilación del panel.');
  if(process.argv.includes('--compilar'))return;
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run',
      '--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{await exercise(browser,built)}finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
