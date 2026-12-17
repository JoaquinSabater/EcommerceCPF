'use strict';
// 1.0 · 14/12/2026 · Tienda de prueba desechable, HTTPS local, sesión y datos sintéticos.
const path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'../../..');
if (!process.env.MYSQL_TEST_HOME && !process.argv.includes('--compilar')) throw Error('Falta MYSQL_TEST_HOME');
if (fs.readdirSync(source).some(f=>f.startsWith('.env'))) throw Error('Usar un clon de ensayo limpio, sin archivos .env');
const arm156=process.argv.includes('--arm156');
const arm158=process.argv.includes('--arm1510')||process.argv.includes('--arm159')||process.argv.includes('--arm158');
const arm157=arm158||process.argv.includes('--arm157');
const rapido=process.argv.includes('--rapido');
const stock=process.argv.includes('--stock');
if(stock&&!process.argv.includes('--pesos'))throw Error('El ensayo de stock requiere --pesos');
const pesos=process.argv.includes('--pesos');
const avisos=process.argv.includes('--avisos');
const silky=process.argv.includes('--silky');
const list1612=process.argv.includes('--lista1612');
const categories1613=process.argv.includes('--subcategorias1613');
if(categories1613&&(list1612||!rapido||process.argv.includes('--replica1610')))
  throw Error('Usar --subcategorias1613 con --rapido y sin otros escenarios de lista o réplica');
if(list1612&&!rapido)throw Error('La prueba de familias completas requiere --rapido');
const cuenta=process.argv.includes('--cuenta');
const replica=process.argv.includes('--replica1610');
if(replica&&!cuenta)throw Error('El ensayo de réplica requiere --cuenta');
if(cuenta&&!silky)throw Error('El ensayo de cuenta requiere --silky');
if(silky&&(!stock||!avisos))throw Error('El ensayo Silky requiere --stock y --avisos');
if(avisos&&!pesos)throw Error('Los avisos requieren el recorrido de dos monedas');
if(pesos&&!rapido)throw Error('El ensayo de pesos requiere --rapido');
if(rapido&&!['--arm1510','--whatsapp','--busqueda','--fichas','--galeria','--rendimiento'].every(k=>process.argv.includes(k)))
  throw Error('Pedido rápido requiere --arm1510 --whatsapp --busqueda --fichas --galeria --rendimiento');
if(arm158&&process.argv.includes('--arm157'))throw Error('Elegí un solo ensayo');
if(arm156&&arm157)throw Error('Elegí --arm156 o --arm157 por separado');
if((arm156||arm157)&&!process.argv.includes('--whatsapp'))throw Error('El ensayo ARM requiere --whatsapp');
process.umask(0o077);
const tmp=fs.mkdtempSync(path.join(__dirname,'prueba-'));
const app=path.join(tmp,'tienda');
if(process.argv.includes('--galeria')&&!process.argv.includes('--fichas'))throw Error('La galería requiere --fichas');
if(process.argv.includes('--fichas')&&!process.argv.includes('--busqueda'))throw Error('Las fichas requieren --busqueda');
const env={PATH:process.env.PATH,HOME:tmp,TMPDIR:tmp,LANG:'C',TZ:'UTC',NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',CI:'true',
  GUEST_CATALOG_V154:process.argv.includes('--rendimiento')?'1':'0',
  GUEST_NOTICES_V163:avisos?'1':'0',NEXT_PUBLIC_GUEST_NOTICES_V163:avisos?'1':'0',
  GUEST_BROWSE_V164:silky?'1':'0',NEXT_PUBLIC_GUEST_BROWSE_V164:silky?'1':'0',
  GUEST_ACCOUNT_V165:cuenta?'1':'0',NEXT_PUBLIC_GUEST_ACCOUNT_V165:cuenta?'1':'0',
  ...(replica?{CLOUDINARY_CLOUD_NAME:'fotos-lab',NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:'fotos-lab',GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',
    GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1'}:{}),
  GUEST_WHATSAPP_V155:process.argv.includes('--whatsapp')?'1':'0',
  GUEST_ARM_V156:arm156||arm157?'1':'0',
  GUEST_ARM_WITHOUT_SELLER_V156:arm156?'1':'0',
  GUEST_ARM_TECHNICAL_V157:arm157?'1':'0',
  GUEST_PROFILE_V1510:arm158?'1':'0',
  GUEST_DETAIL_V159:arm158?'1':'0',
  GUEST_PENDING_V158:arm158?'1':'0',NEXT_PUBLIC_GUEST_PENDING_V158:arm158?'1':'0',
  NEXT_PUBLIC_GUEST_DESIGNS_V158:arm158?'1':'0',
  GUEST_QUICK_V160:rapido?'1':'0',NEXT_PUBLIC_GUEST_QUICK_V160:rapido?'1':'0',
  GUEST_ARS_V161:pesos?'1':'0',NEXT_PUBLIC_GUEST_ARS_V161:pesos?'1':'0',
  GUEST_STOCK_V162:stock?'1':'0',NEXT_PUBLIC_GUEST_STOCK_V162:stock?'1':'0',
  ...(arm157?{GUEST_ARM_SELLER_ID_V157:'901'}:{}),
  GUEST_ERP_SHEETS:process.argv.includes('--fichas')?'1':'0',
  GUEST_GALLERY_V153:process.argv.includes('--galeria')?'1':'0',
  GUEST_SEARCH_V151:process.argv.includes('--busqueda')?'1':'0',NEXT_PUBLIC_CART_PILOT:'0',NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ENABLED:'1',GUEST_SHOW_PRICES:'1',
  GUEST_LIST_FILE_ID:'lista-sintetica',GUEST_CART_CHECKOUT:'1',GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0'};
// Aislar dos rutas ajenas al piloto. No copiar constantes de acceso de la tienda base.
const omit=new Set(['src/app/api/prospectos/validate-token/route.ts','src/app/api/stock-ambulante/exportar/route.ts']);
function safeCopy(src,dst){
  const st=fs.lstatSync(src);
  if(st.isSymbolicLink()||path.basename(src).startsWith('.env'))throw Error('Archivo de configuración o enlace inesperado');
  if(st.isDirectory()){fs.mkdirSync(dst);for(const file of fs.readdirSync(src))safeCopy(path.join(src,file),path.join(dst,file));return}
  assert(st.isFile());
  if(omit.has(path.relative(source,src))){
    fs.writeFileSync(dst,"export async function GET(){return new Response(null,{status:404});}\n");
  }else if(src===path.join(source,'src/data/mysql.ts')){
    fs.writeFileSync(dst,"import type {Pool} from 'mysql2/promise';\nexport const db=new Proxy({} as Pool,{get(_target,key){const pool=(globalThis as typeof globalThis & {cpfLocalPool?:Pool}).cpfLocalPool;if(!pool)throw Error('Sin base de ensayo');const value=Reflect.get(pool,key);return typeof value==='function'?value.bind(pool):value}});\n");
  }else fs.copyFileSync(src,dst);
}
try{
  assert.equal(fs.realpathSync(__dirname),__dirname);
  fs.mkdirSync(app);
  const copy=['src','public','package.json','tsconfig.json','middleware.ts','next.config.ts','postcss.config.mjs','pnpm-lock.yaml'];
  for(const name of copy)safeCopy(path.join(source,name),path.join(app,name));
  fs.symlinkSync(fs.realpathSync(path.join(source,'node_modules')),path.join(app,'node_modules'),'dir');
  const digest=createHash('sha256');
  function audit(file){
    const target=path.join(app,file);
    if(fs.statSync(target).isDirectory()){for(const kid of fs.readdirSync(target).sort())audit(path.join(file,kid));return}
    if(file==='src/data/mysql.ts')return;
    if(omit.has(file)){
      assert.equal(fs.readFileSync(target,'utf8'),"export async function GET(){return new Response(null,{status:404});}\n");
      return;
    }
    const bytes=fs.readFileSync(target);
    assert(bytes.equals(fs.readFileSync(path.join(source,file))));
    digest.update(file).update('\0').update(bytes);
  }
  for(const name of copy)audit(name);
  console.log('Copia cotejada salvo adaptador MySQL y dos rutas externas al ensayo (404) · SHA256',digest.digest('hex'));
  const built=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build'],{cwd:app,timeout:160000,maxBuffer:10e6,encoding:'utf8',
    env:{...env,NEXT_FONT_GOOGLE_MOCKED_RESPONSES:path.join(__dirname,'fuentes.cjs'),NODE_OPTIONS:'--require='+path.join(__dirname,'aislar.cjs')}});
  if(built.status!==0){console.error((built.stdout+'\n'+built.stderr).slice(-1200));throw Error('Falló la compilación aislada')}
  console.log('PASS · Next compilada en carpeta temporal sin .env ni conexión a la red.');
  if(!process.argv.includes('--compilar')){
    const cert=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-keyout','tls.key','-out','tls.crt'],
      {cwd:tmp,env,timeout:10000,stdio:'ignore'});
    if(cert.status!==0)throw Error('No se pudo preparar HTTPS local');
    const modules=fs.realpathSync(path.join(source,'node_modules'));
    const paths=[path.join(modules,'.pnpm/node_modules'),modules,process.env.NODE_PATH].filter(Boolean);
    const extra=list1612?{TEST_LIST_1612:'1',SILKY_1612_HTML:process.env.SILKY_1612_HTML,SILKY_1612_CAPTURE:process.env.SILKY_1612_CAPTURE}:{};
    if(categories1613)Object.assign(extra,{TEST_CATEGORIES_1613:'1',SUBCATEGORIAS_1613_CAPTURE:process.env.SUBCATEGORIAS_1613_CAPTURE});
    const run=spawnSync('python3',[path.join(__dirname,'motor.py'),tmp],{cwd:tmp,env:{...env,...extra,MYSQL_TEST_HOME:path.resolve(process.env.MYSQL_TEST_HOME),CHROME_TEST_PATH:process.env.CHROME_TEST_PATH,NODE_PATH:paths.join(path.delimiter)},stdio:'inherit'});
    process.exitCode=run.status??1;
  }
} finally {
  if(path.dirname(tmp)===__dirname && path.basename(tmp).startsWith('prueba-') && fs.realpathSync(tmp)===tmp)
    fs.rmSync(tmp,{recursive:true,force:true});
}
