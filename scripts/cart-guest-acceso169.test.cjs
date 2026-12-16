'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const {NextRequest,NextResponse}=require('next/server');
const ts=require('typescript');
const path=require.resolve('../src/middleware.ts');
const js=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
function lab(){
  const env={PHOTOS_STAFF_V169:'1',NEXT_PUBLIC_PHOTOS_STAFF_V169:'1',ADMIN_PHOTOS_V167:'1',NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1'};
  const out={};
  compileFunction(js.outputText,['exports','require','process'])(out,name=>name==='next/server'?{NextResponse}:
    {middleware:()=>new Response(null,{status:204})},{env});
  const request=(path,staff=true,method='GET')=>out.middleware(new NextRequest('https://local.invalid'+path,
    {method,headers:staff?{cookie:'__Host-cpf-fotos169=simulada'}:{}}));
  return {env,request};
}
test('Fotos · requiere activación de ambas funciones en cliente y servidor',()=>{
  const {env,request}=lab();
  for(const path of ['/fotos','/api/fotos/sesion','/api/fotos/items','/api/fotos/imagen']){
    const resp=request(path,false);
    assert.equal(resp.headers.get('x-middleware-next'),'1');
    assert.equal(resp.headers.get('x-frame-options'),'DENY');
    assert.match(resp.headers.get('cache-control'),/no-store/);
    for(const flag of Object.keys(env)){
      env[flag]='0';assert.equal(request(path).status,404);env[flag]='1';
    }
  }
});
test('Fotos · sin acceso a administración, comercio, precios, pedidos ni clientes',()=>{
  const {request}=lab();
  for(const path of ['/admin','/admin/items','/api/admin/items','/api/admin/items/fotos','/api/admin/items/toggle',
    '/api/admin/items/toggle-contenido','/api/auth/login','/api/invitado/confirmar','/api/precio',
    '/api/pedidos-preliminares','/api/upload-image','/public','/invitado','/api/prospectos']){
    for(const method of ['GET','POST']){
      assert.equal(request(path,true,method).status,403);
      assert.equal(request(path,false,method).status,204);
    }
  }
});
