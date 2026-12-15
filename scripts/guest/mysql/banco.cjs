'use strict';
process.env.GUEST_LIST_FILE_ID='lista-sintetica';
// 1.0 · 14/12/2026 · Dirección / Tecnología. Solo sobre el socket privado que crea aislado.py.
const assert=require('node:assert/strict');
const net=require('node:net'),dns=require('node:dns');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module'),{randomBytes}=require('node:crypto');
const base=path.resolve(__dirname,'..'),shop=path.resolve(base,'../..'),src=path.join(shop,'src');
const fromShop=createRequire(path.join(shop,'package.json'));
const socketPath='ensayo.sock';
const socketConnect=net.Socket.prototype.connect;
const denegar=()=>{throw Error('Solo se permite el socket de prueba')};
net.Socket.prototype.connect=function(...v){
  const dest=Array.isArray(v[0])?v[0][0]:v[0];
  if((dest?.path===socketPath && !dest.port)||dest===socketPath)return socketConnect.apply(this,v);
  denegar();
};
globalThis.fetch=dns.lookup=dns.promises.lookup=net.Server.prototype.listen=denegar;
const ts=fromShop('typescript'),mysql=fromShop('mysql2/promise');
const leer=archivo=>fs.readFileSync(archivo,'utf8');
function cargador(pool){
  const cache=new Map();
  function load(ruta,base=src){
    if(ruta==='node:crypto'||ruta==='crypto')return require('node:crypto');
    if(ruta==='server-only')return {};
    assert(typeof ruta==='string'&&ruta.length>0);
    let archivo;
    if(ruta.startsWith('@/'))archivo=path.resolve(src,ruta.slice(2));
    else if(path.isAbsolute(ruta))archivo=ruta;
    else if(ruta.startsWith('src/')||ruta.startsWith('./src/'))archivo=path.resolve(shop,ruta);
    else archivo=path.resolve(base,ruta);
    if(!path.extname(archivo))archivo+='.ts';
    assert(archivo.startsWith(src+path.sep)&&/\.tsx?$/.test(archivo),'Ruta ajena a src');
    if(archivo===path.join(src,'data/mysql.ts'))return {db:pool};
    assert(fs.realpathSync(archivo)===archivo,'No se admiten enlaces fuera de la copia');
    if(cache.has(archivo))return cache.get(archivo).exports;
    const js=ts.transpileModule(leer(archivo),{fileName:archivo,compilerOptions:{
      module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true
    },reportDiagnostics:true});
    assert(!(js.diagnostics||[]).some(x=>x.category===ts.DiagnosticCategory.Error),'No se pudo transpilar el módulo');
    const mod={exports:{}};
    cache.set(archivo,mod);
    try{
      const fn=vm.compileFunction(js.outputText,['require','module','exports','console','__filename','__dirname'],{filename:archivo});
      fn(dep=>load(dep,path.dirname(archivo)),mod,mod.exports,{log(){},warn(){},info(){},error(){},debug(){}},archivo,path.dirname(archivo));
    }catch(e){cache.delete(archivo);throw e}
    return mod.exports;
  }
  return ruta=>load(ruta);
}
async function instancia(data){
  assert(data===process.cwd()&&fs.realpathSync(data)===data&&path.dirname(path.dirname(data))===fs.realpathSync(__dirname));
  assert(path.basename(data)==='data'&&/^motor-[a-zA-Z0-9_-]+$/.test(path.basename(path.dirname(data))));
  assert(fs.lstatSync(socketPath).isSocket() && (fs.statSync(data).mode & 0o077)===0);
  const cfg={socketPath,user:'root',connectTimeout:5000,multipleStatements:false};
  const conn=await mysql.createConnection(cfg);
  try{
    const [[server]]=await conn.query('SELECT @@global.datadir AS data, @@global.skip_networking AS offline, @@global.socket AS sock, VERSION() AS motor');
    assert(Number(server.offline)===1 && fs.realpathSync(server.data)===data && fs.realpathSync(server.sock)===fs.realpathSync(socketPath));
    const [bases]=await conn.query('SHOW DATABASES');
    assert(bases.every(x=>/^(?:sys|information_schema|mysql|performance_schema)$/.test(x.Database)),'Servidor con bases preexistentes');
    const database='prueba_'+randomBytes(8).toString('hex');
    await conn.query('CREATE DATABASE '+database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
    console.log('MySQL '+server.motor+' · socket local y directorio temporal cotejados');
    return mysql.createPool({...cfg,database,charset:'UTF8MB4_BIN',connectionLimit:8});
  }finally{await conn.end()}
}
async function iniciar(){
  const [, ,prueba,data]=process.argv;
  if(prueba==='--preflight'){
    const fake=Object.freeze({}),load=cargador(fake);
    assert.equal(load('@/data/mysql').db,fake);
    assert.equal(load('data/mysql.ts').db,fake);
    assert.equal(typeof load('src/lib/cartStore.ts').createCartReader,'function');
    assert.equal(typeof load('@/data/data').crearPedidoPreliminar,'function');
    assert.equal(typeof load('@/lib/guestCatalog').getGuestCatalog,'function');
    assert.equal(typeof load('lib/cartCheckout').checkoutDraft,'function');
    assert.equal(typeof require('./arranque.cjs'),'function');
    console.log('OK · Carga TS y sustitución local de datos. SQL todavía sin ejecutar.');
    return;
  }
  assert(prueba?.startsWith(base+path.sep)&&fs.realpathSync(prueba)===prueba&&prueba.endsWith('.cjs'));
  const pool=await instancia(data);
  try{
    for(const file of [path.join(__dirname,'esquema.sql'),path.join(shop,'scripts/cart-links.sql')]){
      const sentencias=leer(file).replace(/^\s*--[^\n]*/gm,'').split(';').map(x=>x.trim()).filter(Boolean);
      for(const sql of sentencias){
        assert(/^(?:CREATE (?:TABLE|FUNCTION) |INSERT INTO )/i.test(sql),'Solo se crean y pueblan las tablas de ensayo');
        const sinVendedor=prueba.endsWith('/arm156/pruebas-oportunidad.cjs')||prueba.endsWith('/erp/primera.cjs');
        const fixture=sinVendedor&&sql.startsWith('CREATE TABLE pedidos (')
          ?sql.replace('vendedor_id INT NOT NULL DEFAULT 1','vendedor_id INT NULL'):sql;
        // El ensayo de MySQL usa 0 como renglón pendiente. El de navegador usa NULL.
        const conCero=prueba.endsWith('/arm158/pruebas.cjs')&&fixture.startsWith('CREATE TABLE pedido_preliminar_detalle (');
        await pool.query(conCero?fixture.replace('pedido_id BIGINT NULL,','pedido_id BIGINT NULL DEFAULT 0,'):fixture);
      }
    }
    const ensayo=require(prueba);
    assert(typeof ensayo==='function','Exportá la función de ensayo en module.exports');
    await ensayo(pool,cargador(pool));
  }finally{await pool.end()}
}
iniciar().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
