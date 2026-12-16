'use strict';
// node scripts/guest/pedido167/fotos-ui.cjs [--compilar]
// FOTOS_UI_CAPTURA opcional indica un PNG local. No abre puertos ni usa servicios reales.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {Script}=require('node:vm');
const ts=require('typescript');
const {compile}=require('tailwindcss');
const read=file=>readFileSync(file,'utf8');
const base=path.resolve(__dirname,'../../../src/components/AdminComponents');
const origin='https://admin.invalid',images='https://fotos.invalid';
const endpoint=origin+'/api/admin/items/fotos?id=123';
const item={id:123,nombre:'Funda de silicona de ensayo',subcategoria_id:6,
  subcategoria_nombre:'Fundas',disponible:true,contenido_especial:false,total_articulos:20};
const trace=text=>console.log('PASS · Fotos 1.6.7 · '+text);

async function build(){
  // Cargar los componentes y el CSS del repositorio. Sólo se sustituyen la sesión,
  // la navegación y los extremos que normalmente exigirían un servidor.
  const production=(packageName,name=packageName)=>{
    const entry=require.resolve(packageName,{paths:[path.dirname(require.resolve('react-dom/client'))]});
    return read(path.join(path.dirname(entry),'cjs',name+'.production.js'));
  };
  const css=read(path.join(base,'adminPhotos167.module.css'));
  const classes=Object.fromEntries([...css.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(m=>[m[1],m[1]]));
  const files={
    react:production('react'),'react/jsx-runtime':production('react','react-jsx-runtime'),
    'react-dom':production('react-dom'),'react-dom/client':production('react-dom','react-dom-client'),
    scheduler:production('scheduler'),'lucide-react':read(require.resolve('lucide-react')),
    './adminPhotos167.module.css':'module.exports='+JSON.stringify(classes),
    '@/hooks/useAuth':'const auth={user:{},isAdmin:true,loading:false};exports.useAuth=()=>auth;',
    'next/navigation':'const router={push(){throw Error("Navegación inesperada")}};exports.useRouter=()=>router;',
    '@/lib/swal':'exports.showError=()=>{throw Error("Alerta inesperada")};'
  };
  const tokens=new Set();
  for(const name of ['AdminItems','AdminPhotos167']){
    const fileName=path.join(base,name+'.tsx'),source=read(fileName);
    for(const candidate of source.match(/[\w-]+(?::[\w-]+)*/g)??[])tokens.add(candidate);
    const js=ts.transpileModule(source,{fileName,reportDiagnostics:true,compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true
    }});
    assert.equal(js.diagnostics?.length??0,0,'Error al compilar '+name);
    files['./'+name]=js.outputText;
  }
  const modules=Object.entries(files).map(([id,code])=>
    JSON.stringify(id)+':function(require,module,exports){\n'+code+'\n}').join(',\n');
  const bundle='(()=>{const process={env:{NODE_ENV:"production",NEXT_PUBLIC_ADMIN_PHOTOS_V167:"1"}};'+
    'const modules={'+modules+'},cache={};function load(id){if(!cache[id]){if(!modules[id])throw Error("Módulo faltante "+id);'+
    'const mod=cache[id]={exports:{}};modules[id](load,mod,mod.exports)}return cache[id].exports}'+
    'load("react-dom/client").createRoot(document.querySelector("main")).render(load("react").createElement(load("./AdminItems").default))})();';
  new Script(bundle);
  const tw=name=>read(require.resolve('tailwindcss/'+name+'.css'));
  const styles=await compile('@layer theme,base,utilities;@layer theme{'+tw('theme')+'}@layer base{'+
    tw('preflight')+'}@layer utilities{@tailwind utilities;}');
  return {bundle,css:styles.build([...tokens])+'\nbody{font-family:Arial,sans-serif}\n'+css};
}

async function exercise(browser,{bundle,css}){
  const ctx=await browser.newContext({viewport:{width:1200,height:900},serviceWorkers:'block',locale:'es-AR'});
  const requests=[],errors=[];
  const versions=['a','b','c','d'].map(n=>n.repeat(64));
  let revision=0;
  const photos={cover:images+'/portada.png',photo:null,photo2:null,photo3:null,photo4:null};
  const snapshot=()=>({itemId:item.id,version:versions[revision],photos:{...photos}});
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=req.url(),method=req.method();
    if(url===origin+'/'&&method==='GET')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Fotos de ensayo</title><main></main></html>'});
    if(url===origin+'/api/admin/items'&&method==='GET')return route.fulfill({json:{success:true,items:[item]}});
    if(url===origin+'/api/admin/subcategorias'&&method==='GET')return route.fulfill({json:{success:true,subcategorias:[{id:6,nombre:'Fundas'}]}});
    if(url.startsWith(images+'/')&&req.resourceType()==='image'){
      const color=url.endsWith('portada.png')?'#177683':'#7a55aa';
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><rect width="180" height="180" fill="#f1f5fa"/><rect x="50" y="15" width="80" height="150" rx="13" fill="'+color+'"/><circle cx="70" cy="35" r="11" fill="white"/></svg>'});
    }
    if(url===endpoint){
      requests.push(method);
      if(method==='GET')return route.fulfill({json:snapshot()});
      if(method==='POST'&&/^multipart\/form-data;\s*boundary=/i.test(req.headers()['content-type']??'')&&revision<3){
        revision++;
        photos.photo2=images+'/vista-'+revision+'.png';
        if(revision===2)return route.fulfill({status:409,json:{code:'CHANGED'}});
        return route.fulfill({json:snapshot()});
      }
    }
    errors.push('Solicitud bloqueada '+method+' '+new URL(url).pathname);
    return route.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror',error=>errors.push(error.message));
  // Inspeccionar la ficha multipart antes de que el navegador serialice el archivo.
  await p.addInitScript(()=>{
    const send=window.fetch.bind(window);
    window.testUploads=[];
    window.fetch=(url,options)=>{
      if(options?.body instanceof FormData){
        const data=options.body,file=data.get('file');
        window.testUploads.push({keys:[...data.keys()].sort(),slot:data.get('slot'),version:data.get('version'),
          size:file?.size,type:file?.type,name:file?.name});
      }
      return send(url,options);
    };
  });
  try{
    await p.goto(origin+'/');
    await p.addStyleTag({content:css});
    await p.addScriptTag({content:bundle});
    const row=p.locator('button[data-admin-photos="123"]');
    await row.click();
    const dialog=p.locator('dialog[open]');
    await dialog.waitFor();
    await dialog.getByText('Fotos de '+item.nombre,{exact:true}).waitFor();
    const slot=id=>dialog.locator('[data-photo-slot="'+id+'"]');
    await slot('photo2').waitFor();
    const ids=await dialog.locator('[data-photo-slot]').evaluateAll(all=>all.map(b=>b.dataset.photoSlot).sort());
    assert.deepEqual(ids,Object.keys(photos).sort());
    const file=dialog.locator('input[type=file]');
    assert.equal(await file.count(),1);
    const button=name=>dialog.getByRole('button',{name,exact:true});
    const mobile=async width=>{
      await p.setViewportSize({width,height:844});
      await dialog.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
      assert(await dialog.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return document.documentElement.scrollWidth<=innerWidth+1&&box.left>=-1&&box.right<=innerWidth+1&&
          el.scrollWidth<=el.clientWidth+1&&[...el.querySelectorAll('[data-photo-slot]')].every(b=>b.scrollWidth<=b.clientWidth+1);
      }),'Desborde horizontal a '+width+' px');
    };
    const upload=async(type,name,color)=>{
      const data=await p.evaluate(({color,type})=>{
        const c=document.createElement('canvas');c.width=400;c.height=400;
        const g=c.getContext('2d');
        g.fillStyle='#eaf2fb';g.fillRect(0,0,400,400);g.fillStyle=color;
        g.beginPath();g.roundRect(118,36,164,328,24);g.fill();
        g.fillStyle='#fff';g.beginPath();g.arc(155,75,22,0,2*Math.PI);g.fill();
        return c.toDataURL(type);
      },{color,type});
      assert(data.startsWith('data:'+type+';base64,'));
      const buffer=Buffer.from(data.split(',')[1],'base64');
      await file.setInputFiles({name,mimeType:type,buffer});
      const preview=dialog.locator('img[src^="blob:"],img[src^="data:image/"]').first();
      await preview.waitFor();
      await preview.evaluate(img=>img.decode());
      return {keys:['file','slot','version'],slot:'photo2',size:buffer.length,type,name};
    };
    await slot('photo2').click();
    for(const [name,mimeType,buffer,notice] of [
      ['texto.txt','text/plain',Buffer.from('archivo de prueba'),/hasta 5 MiB/i],
      ['grande.png','image/png',Buffer.alloc(5*1024*1024+1),/hasta 5 MiB/i],
      ['invalido.png','image/png',Buffer.from('imagen inválida'),/No se puede mostrar/i]
    ]){
      await file.setInputFiles({name,mimeType,buffer});
      await dialog.locator('[role=alert]').filter({hasText:notice}).waitFor();
      assert(!await button('Guardar foto').isEnabled());
    }
    const first=await upload('image/png','funda.png','#db6b3d');
    await mobile(360);
    await mobile(390);
    if(process.env.FOTOS_UI_CAPTURA)await p.screenshot({path:process.env.FOTOS_UI_CAPTURA,animations:'disabled'});
    assert.deepEqual(requests,['GET']);
    assert.deepEqual(await p.evaluate(()=>window.testUploads),[]);
    trace('Fila de artículo, cinco posiciones, vista previa sin envío y móvil de 360 y 390 px.');
    await button('Guardar foto').click();
    await dialog.locator('[role=status]').filter({hasText:/Foto guardada en Foto 2/i}).waitFor();
    assert.deepEqual(requests,['GET','POST']);
    assert.deepEqual(await p.evaluate(()=>window.testUploads),[{...first,version:versions[0]}]);
    trace('Guardado PNG con la versión consultada y la posición elegida.');
    await slot('photo2').click();
    const second=await upload('image/jpeg','segunda.jpg','#227884');
    await button('Reemplazar foto').click();
    await dialog.locator('[role=alert]').filter({hasText:/Otra persona/i}).waitFor();
    await mobile(360);
    const replace=button('Reemplazar foto');
    assert(!await replace.isVisible()||!await replace.isEnabled(),'No debe sobrescribir tras el conflicto');
    assert.deepEqual(requests,['GET','POST','POST']);
    await button('Volver a consultar').click();
    await p.waitForFunction(()=>!document.querySelector('dialog [role=alert]')?.textContent?.includes('Otra persona'));
    await slot('photo2').click();
    const third=await upload('image/webp','revision.webp','#684da3');
    assert.deepEqual(requests,['GET','POST','POST','GET']);
    await button('Reemplazar foto').click();
    await dialog.locator('[role=status]').filter({hasText:/Foto (guardada|reemplazada) en Foto 2/i}).waitFor();
    assert.deepEqual(await p.evaluate(()=>window.testUploads),[
      {...first,version:versions[0]},{...second,version:versions[1]},{...third,version:versions[2]}]);
    assert.deepEqual(requests,['GET','POST','POST','GET','POST']);
    assert.equal(await slot('photo2').locator('img').getAttribute('src'),photos.photo2);
    assert.equal(await slot('cover').locator('img').getAttribute('src'),images+'/portada.png');
    await button('Cerrar').click();
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    trace('Conflicto 409, nueva consulta, reemplazo WebP y cierre. Sin conexiones externas.');
  }catch(error){
    console.error('Interacciones del ensayo',requests,errors);
    console.error((await p.locator('body').innerText()).slice(-750));
    throw error;
  }finally{await ctx.close()}
}

async function main(){
  const built=await build();
  trace('Componentes React y estilos compilados en memoria.');
  if(process.argv.includes('--compilar'))return;
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run',
      '--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{await exercise(browser,built)}finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
