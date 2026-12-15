'use strict';
// Desde la raíz de una copia limpia. No heredar parámetros de servicios del equipo.
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const raiz=path.resolve(__dirname,'../../..');
const pruebas=fs.readdirSync(path.join(raiz,'scripts')).filter(f=>/^cart-.*\.test\.cjs$/.test(f)).sort();
if(!pruebas.length || fs.readdirSync(raiz).some(f=>f.startsWith('.env')))throw Error('Usar una copia limpia de ensayo sin .env');
if(!process.env.MYSQL_TEST_HOME)throw Error('Definí MYSQL_TEST_HOME con la distribución MySQL 8 de laboratorio.');
const env={NODE_ENV:'test',TZ:'UTC',NEXT_TELEMETRY_DISABLED:'1',LANG:'C'};
for(const k of ['PATH','TMPDIR','MYSQL_TEST_HOME','CHROME_TEST_PATH','NODE_PATH'])if(process.env[k])env[k]=process.env[k];
const node=process.execPath;
const ejecutar=(programa,...args)=>{
  const res=spawnSync(programa,args,{cwd:raiz,env,stdio:'inherit',timeout:360000});
  if(res.status!==0)throw Error('Ensayo incompleto en '+args.join(' '));
};
ejecutar(node,'--test',...pruebas.map(f=>'scripts/'+f),'scripts/guest/erp/lista.test.cjs','scripts/guest/erp/arm.test.cjs');
for(const archivo of ['acceso','catalogo','rutas']) ejecutar(node,'scripts/guest/'+archivo+'.cjs');
ejecutar(node,'node_modules/typescript/bin/tsc','--noEmit','--incremental','false');
console.log('PASS · TypeScript sin errores');
for(const archivo of ['erp/prueba','erp/variantes','erp/primera','transaccion','protectores-20']) ejecutar('python3','scripts/guest/mysql/aislado.py','scripts/guest/'+archivo+'.cjs');
ejecutar(node,'scripts/guest/integral/ejecutar.cjs');
console.log('PASS · Ensayo de carrito ERP completo. Sin publicación.');
