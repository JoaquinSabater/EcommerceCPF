'use strict';
// 1.0 · 14/12/2026 · Integración local desde una tienda compilada hasta MySQL temporal.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),https=require('node:https');
const {createRequire}=require('node:module'),{randomBytes}=require('node:crypto'),assert=require('node:assert/strict');
const data=process.cwd(),tmp=path.dirname(data),app=path.join(tmp,'tienda'),root=path.resolve(__dirname,'../../..');
assert.equal(path.dirname(tmp),__dirname);assert.equal(path.basename(data),'data');
assert(/^prueba-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)) && fs.realpathSync(data)===data && !(fs.statSync(data).mode&0o077));
const socketPath='ensayo.sock';
assert(fs.lstatSync(socketPath).isSocket());
const {a,b}=require('./mercaderia.cjs');
const cliente=require('./cliente.cjs'),read=f=>fs.readFileSync(f,'utf8');
const req=createRequire(path.join(root,'package.json'));
const poolLib=req('mysql2/promise'),bcrypt=req('bcryptjs');
const connect=net.Socket.prototype.connect;
let port=0;
net.Socket.prototype.connect=function(...args){
  const addr=Array.isArray(args[0])?args[0][0]:args[0];
  const db=(addr?.path===socketPath||addr===socketPath)&&process.cwd()===data;
  const self=port>0&&addr?.host==='127.0.0.1'&&Number(addr.port)===port;
  if(!db&&!self)throw Error('Conexión exterior denegada durante la prueba');
  return connect.apply(this,args);
};
async function base(){
  const opts={socketPath,user:'root',connectTimeout:5000,multipleStatements:false};
  const cx=await poolLib.createConnection(opts);
  try{
    const [[m]]=await cx.query('SELECT @@global.datadir AS data, @@global.skip_networking AS offline, @@global.socket AS sock, VERSION() AS motor');
    assert(Number(m.offline)===1 && fs.realpathSync(m.data)===data && fs.realpathSync(m.sock)===fs.realpathSync(socketPath));
    const [bases]=await cx.query('SHOW DATABASES');
    assert(bases.every(x=>/^(?:sys|information_schema|mysql|performance_schema)$/.test(x.Database)));
    const database='tienda_'+randomBytes(8).toString('hex');
    await cx.query('CREATE DATABASE '+database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
    console.log('PASS · MySQL '+m.motor+' sin TCP, validado el directorio de prueba y el socket efímero.');
    return poolLib.createPool({...opts,database,charset:'UTF8MB4_BIN',connectionLimit:8});
  }finally{await cx.end()}
}
const whatsapp=process.env.GUEST_WHATSAPP_V155==='1';
const cuenta=process.env.GUEST_ACCOUNT_V165==='1';
const arm156=process.env.GUEST_ARM_V156==='1';
const arm157=process.env.GUEST_ARM_TECHNICAL_V157==='1';
assert(!arm156||whatsapp);
assert(!arm157||(arm156&&process.env.GUEST_ARM_SELLER_ID_V157==='901'&&process.env.GUEST_ARM_WITHOUT_SELLER_V156==='0'));
async function seed(pool,password){
  for(const file of ['scripts/guest/mysql/esquema.sql','scripts/cart-links.sql','scripts/guest-orders.sql']){
    const statements=read(path.join(root,file)).replace(/^\s*--[^\n]*/gm,'').split(';').map(x=>x.trim()).filter(Boolean);
    for(const sql of statements){
      assert(/^(?:CREATE (?:TABLE|FUNCTION) |INSERT INTO )/i.test(sql));
      const fixture=arm156&&!arm157&&sql.startsWith('CREATE TABLE pedidos (')
        ?sql.replace('vendedor_id INT NOT NULL DEFAULT 1','vendedor_id INT NULL'):sql;
      await pool.query(fixture);
    }
  }
  if(whatsapp){
    process.env.GUEST_ARM_SECRET=randomBytes(32).toString('hex');
    await require('../whatsapp/ensayo.cjs').seed(pool);
  } else await require('../mysql/lista.cjs')(pool);
  await pool.query('ALTER TABLE clientes ADD cuit_dni VARCHAR(15), ADD nombre VARCHAR(32), ADD apellido VARCHAR(32), ADD email VARCHAR(160), ADD telefono VARCHAR(24)');
  await pool.query("UPDATE clientes SET cuit_dni=LPAD(id,11,'0'), nombre='Cliente', apellido='Sintético', email='ensayo@local.invalid',telefono='';");
  await pool.query('ALTER TABLE clientes_auth ADD password_hash VARCHAR(100), ADD email_verified TINYINT NOT NULL DEFAULT 1');
  if(process.env.GUEST_PENDING_V158==='1'){
    await require('../arm1510/maestros.cjs')(pool);
    await require('../arm158/instalar.cjs').banco(pool);
  }
  if(process.env.GUEST_QUICK_V160==='1')await require('./rapido.cjs').seed(pool);
  if(process.env.GUEST_ARS_V161==='1')await require('./pesos.cjs').seed(pool);
  if(process.env.GUEST_STOCK_V162==='1')await require('../stock162/instalar.cjs')(pool);
  if(cuenta)await require('./cuenta165.cjs').install(pool);
  if(!arm156)await pool.execute('UPDATE clientes_auth SET password_hash=? WHERE cliente_id=37',[await bcrypt.hash(password,8)]);
  assert.equal(Number((await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n),0);
}
async function run(){
  const password=randomBytes(18).toString('hex'),account=arm156?'00000000041':'00000000037';
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  const pool=await base();
  let shop,serve,origin;
  const api={};
  const server=https.createServer({key:fs.readFileSync(path.join(tmp,'tls.key')),cert:fs.readFileSync(path.join(tmp,'tls.crt'))},async (request,response)=>{
    try{
      if(!serve || request.headers.host!=='127.0.0.1:'+port||request.socket.remoteAddress!=='127.0.0.1'){
        response.writeHead(403);response.end();return;
      }
      const target=new URL(request.url,origin),url=target.pathname;
      const allowed=['/','/public','/public/carrito','/invitado','/favicon.ico','/logo_orange_on_transparent.png','/cart.svg','/not-image.png','/api/auth/login','/api/invitado/productos','/api/invitado/revisar','/api/invitado/confirmar'];
      if(process.env.GUEST_SEARCH_V151==='1')allowed.push('/api/search');
      if(process.env.GUEST_PROFILE_V1510==='1')allowed.push('/api/invitado/catalogos');
      if(process.env.GUEST_NOTICES_V163==='1')allowed.push('/invitado/activar','/api/invitado/activar');
      if(process.env.GUEST_ARS_V161==='1')allowed.push('/api/invitado/cotizacion');
      if(cuenta)allowed.push('/api/invitado/cuenta');
      if(whatsapp)allowed.push('/api/invitado/arm','/api/invitado/seleccion','/invitado/seleccion');
      if(target.origin!==origin||(!allowed.includes(url)&&!url.startsWith('/_next/static/')&&url!=='/_next/image')){
        response.writeHead(404);response.end();return;
      }
      if(url.startsWith('/api/'))response.on('finish',()=>{
        const k=request.method+' '+url+' '+response.statusCode;
        api[k]=(api[k]||0)+1;
      });
      await serve(request,response);
    }catch(error){console.error('Error en servidor local',error?.code||error?.name);if(!response.headersSent)response.writeHead(500);response.end()}
  });
  try{
    await seed(pool,password);
    const replica=process.env.GUEST_REPLICA_V1610==='1'?require('../replica1610/flujo.cjs'):null;
    if(replica)await replica.install({pool,tmp});
    if(process.env.GUEST_ERP_SHEETS==='1'){
      // Solo en la base efímera. La tienda se limita a consultar las tablas existentes.
      await pool.query('CREATE TABLE item_fichas (item_id INT PRIMARY KEY, revision INT NOT NULL, actual JSON, propuesta JSON, FOREIGN KEY (item_id) REFERENCES items(id))');
      await pool.query('ALTER TABLE item_detalle ADD foto2_url VARCHAR(255), ADD foto3_url VARCHAR(255), ADD foto4_url VARCHAR(255)');
    }
    if(process.env.GUEST_SEARCH_V151==='1'){
      const index=JSON.stringify({schema:1,version:'ensayo-1',status:'approved',rules:[
        {sku:'QALAB0006',title:'Diseño Azul',model:'A57',brand:'Samsung',category:'Protectores',kind:'camara'}
      ]});
      process.env.GUEST_INDEX_FILE=path.join(tmp,'fichas-sinteticas.json');
      fs.writeFileSync(process.env.GUEST_INDEX_FILE,index,{flag:'wx',mode:0o600});
      process.env.GUEST_INDEX_SHA256=require('node:crypto').createHash('sha256').update(index).digest('hex');
    }
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
    port=server.address().port;
    origin=process.env.GUEST_CART_ORIGIN='https://127.0.0.1:'+port;
    globalThis.cpfLocalPool=pool;
    shop=req('next')({dir:app,dev:false,hostname:'127.0.0.1',port,httpServer:server});
    await shop.prepare();
    serve=shop.getRequestHandler();
    assert.equal(process.cwd(),data);
    console.log('PASS · HTTPS local listo. Inicio con verificación de contraseña y cuenta de ensayo.');
    if(process.env.TEST_CATEGORIES_1613==='1')return await require('./verificar-1613.cjs')({pool,origin});
    if(process.env.TEST_LIST_1612==='1')return await require('./verificar-1612.cjs')({pool,origin});
    if(replica)return await replica.run({pool,tmp,origin});
    if(whatsapp){
      // En el escenario digital se crea la cuenta de prueba después de la solicitud de alta.
      const crearCuenta=async()=>{
        assert(arm156);
        const [[prev]]=await pool.execute('SELECT COUNT(*) n FROM clientes WHERE id=41 OR cuit_dni=?',[account]);
        assert.equal(Number(prev.n),0);
        await pool.execute("INSERT INTO clientes(id,habilitado,razon_social,vendedor_id,cuit_dni,nombre,apellido,email,telefono,prospecto_id) VALUES(41,1,'Comercio de ensayo',?,?,'Cliente','Sintético','prueba@local.invalid','',501)",[arm157?901:null,account]);
        await pool.execute('INSERT INTO clientes_auth(id,cliente_id,password_hash) VALUES(3,41,?)',[await bcrypt.hash(password,8)]);
      };
      await require('../whatsapp/ensayo.cjs').run({origin,account,password,pool,crearCuenta});
      if(cuenta)await require('./cuenta165.cjs').run({pool,origin});
      if(process.env.GUEST_BROWSE_V164==='1'){
        await require('./verificar-silky.cjs')({pool,origin});
        await require('./verificar-silicona.cjs')({pool,origin});
      }
      if(process.env.GUEST_ARS_V161==='1')assert(api['GET /api/invitado/cotizacion 200']>=1);
      for(const route of ['POST /api/invitado/arm 200','POST /api/invitado/seleccion 200']){
        assert(api[route]>=1,'Falta '+route);
      }
      return;
    }
    await cliente({origin,account,password,pool});
    for(const path of ['POST /api/auth/login 200',(process.env.GUEST_SEARCH_V151==='1'?'POST':'GET')+' /api/invitado/productos 200','POST /api/invitado/revisar 200','POST /api/invitado/confirmar 200']){
      assert(api[path]>=1,'No se verificó '+path);
    }
    const [rows]=await pool.query('SELECT id,cliente_id FROM pedido_preliminar ORDER BY id');
    assert.equal(rows.length,1);assert.equal(Number(rows[0].cliente_id),37);
    const [lines]=await pool.execute('SELECT articulo_codigo_interno AS sku, cantidad_solicitada AS n, precio_unitario AS p FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY sku',[rows[0].id]);
    assert.deepEqual(lines.map(v=>[v.sku,Number(v.n),Math.round(Number(v.p)*100)]),[[a,200,75],[b,100,95]]);
    const [ack]=await pool.query('SELECT pedido_id, cliente_id FROM carrito_invitado_acuses');
    assert.equal(ack.length,1);assert.equal(ack[0].pedido_id,rows[0].id);assert.equal(Number(ack[0].cliente_id),37);
    console.log('PASS · Un pedido preliminar en MySQL, dos líneas, 300 unidades, USD 245,00 y un acuse para el titular correcto.');
  }finally{
    console.log('Rutas locales verificadas',JSON.stringify(api));
    serve=null;
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    if(shop)await shop.close();
    delete globalThis.cpfLocalPool;
    await pool.end();
  }
}
run().then(()=>process.exit(0)).catch(e=>{console.error(String(e.stack||e.name||'Error de prueba').slice(0,900));process.exit(1)});
