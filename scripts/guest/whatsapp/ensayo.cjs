'use strict';
// Prueba únicamente en servidor.cjs, HTTPS de loopback + MySQL sin TCP. Sin conexión con Meta.
const fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {randomBytes}=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const arm=require('./arm/index.cjs');
const {initialItems,finalItems}=arm;
const {ficha}=require('../erp/lista.test.cjs'),{publicar}=require('../erp/lista.cjs');
const products=finalItems.map(({sku,unitCents})=>({sku,unit_cents:unitCents,step:1}));
const ref=()=>randomBytes(16).toString('hex');
const trace=(...args)=>console.log('PASS ·',...args);
const arm156=process.env.GUEST_ARM_V156==='1';
const arm157=process.env.GUEST_ARM_TECHNICAL_V157==='1';
const tecnico=arm157?901:null;
assert(!arm157||(arm156&&process.env.GUEST_ARM_SELLER_ID_V157==='901'&&process.env.GUEST_ARM_WITHOUT_SELLER_V156==='0'));
async function laboratorio(pool){
  const [[db]]=await pool.query('SELECT DATABASE() AS base, @@global.skip_networking AS offline');
  assert.equal(Number(db.offline),1);assert.match(db.base,/^tienda_[a-f0-9]{16}$/);
}
async function seed(pool){
  await laboratorio(pool);
  await pool.query(fs.readFileSync(path.join(__dirname,'ensayo.sql'),'utf8'));
  await pool.query('INSERT INTO articulos (codigo_interno,modelo,item_id,precio_venta,ubicacion,es_pesificado,stock_actual,code) VALUES ?',
    [products.map(({sku,unit_cents})=>[sku,sku,3,unit_cents/100,'SALA',0,22,sku])]);
  await pool.query('INSERT INTO ensayo_stock VALUES ?',[products.map(({sku})=>[sku,22,2])]);
  await pool.query('INSERT INTO ensayo_admisibles VALUES ?',[products.map(({sku})=>[sku])]);
  await require('../mysql/lista.cjs')(pool,products);
  if(arm156){
    // Sólo sobre la base efímera. La variante 1.5.7 mantiene ambos vendedores obligatorios.
    if(arm157){
      await pool.query('ALTER TABLE clientes ADD prospecto_id BIGINT NULL');
      await pool.query('ALTER TABLE pedido_preliminar MODIFY cliente_id INT NULL');
      await pool.query('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
      await pool.query("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES(901,'ARM – Captación Digital',0)");
      const registro=await pool.getConnection();
      try{assert.equal(await require('../arm157/registro.cjs').registrarTecnico(registro,901),'registrado')}
      finally{registro.release()}
      const [[columns]]=await pool.query(`SELECT COUNT(*) n FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('clientes','pedido_preliminar')
        AND COLUMN_NAME='vendedor_id' AND IS_NULLABLE='NO'`);
      assert.equal(Number(columns.n),2);
    }else await pool.query('ALTER TABLE clientes MODIFY vendedor_id INT NULL, ADD prospecto_id BIGINT NULL');
    const ddl=fs.readFileSync(path.join(__dirname,'../arm156/oportunidad.sql'),'utf8')+
      (arm157?fs.readFileSync(path.join(__dirname,'../arm157/atribucion.sql'),'utf8'):'');
    for(const sql of ddl.replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
      assert(/^CREATE (?:OR REPLACE )?(?:TABLE|SQL SECURITY INVOKER VIEW) arm_/.test(sql));
      await pool.query(sql);
    }
  }
}
async function change(pool,difference){
  const list=structuredClone(products);
  const cx=await pool.getConnection();
  try{
    list[0].unit_cents=difference?225:200;
    await cx.execute("UPDATE articulos SET precio_venta=? WHERE codigo_interno='PROTEC01'",[list[0].unit_cents/100]);
    await cx.execute("UPDATE ensayo_stock SET fisico=? WHERE sku='PROTEC02'",[difference?2:22]);
    const result=await publicar(cx,ficha(list,{version:difference?'12.0':'13.0'}),'lista-sintetica');
    assert.equal(result.estado,'activa');
  }finally{cx.release()}
}
async function comprobarEtapa(armPost,command,stage,accountId=null,orderId=null){
  const status=await armPost(command('status'));
  assert.equal(status.bound,accountId!==null);
  assert.equal(status.received,orderId!==null);
  const o=status.opportunity;
  assert.equal(o.captor,'ARM_CAPTACION_DIGITAL');
  assert.equal(o.stage,stage);
  assert.equal(o.accountId,accountId);
  assert.equal(o.orderId,orderId);
  assert.equal(o.converted,false);
  assert(typeof o.nextAction==='string'&&o.nextAction.trim().length>0);
}
async function verificarAlta({pool,ids,armPost,command,crearCuenta}){
  await laboratorio(pool);
  const {capture,series,subject}=ids;
  const bind=command('bind',{accountId:41});
  const retenido=async(status,code)=>{
    assert.equal((await armPost(bind,status)).code,code);
    await comprobarEtapa(armPost,command,'alta_solicitada');
    const [[row]]=await pool.execute("SELECT JSON_LENGTH(estado,'$.items') n FROM carrito_wa_borradores WHERE serie=?",[series]);
    assert.equal(Number(row.n),20);
    const [[ack]]=await pool.query('SELECT COUNT(*) n FROM carrito_invitado_acuses');
    assert.equal(Number(ack.n),0);
  };
  await comprobarEtapa(armPost,command,'alta_solicitada');
  // La solicitud del interesado no crea ni habilita cuentas. Se simulan las
  // decisiones operativas de fuentes separadas sobre un cliente nuevo.
  await crearCuenta();
  const entrada=await pool.getConnection();
  try{
    const ficha={prospecto_id:capture.prospectId,revision:2,estado:'presentada'};
    const alta={prospecto_id:capture.prospectId,revision:2,comercio:capture.commerce,titular:subject,
      cliente_id:41,referencia:ref(),vence:Date.now()+3600000,administracion:1,ventas:1,identidad:1};
    assert.equal(await require('../arm156/alta.cjs').registrarAlta(entrada,ficha,alta),'registrada');
  }finally{entrada.release()}
  const dictamen=async(revision,revocar=false)=>{
    const cx=await pool.getConnection();
    try{
      const {registrarPrimera}=require('../erp/arm.cjs');
      const result=await registrarPrimera(cx,revocar?{cliente_id:41,revision,revocar}:{serie:series,titular:subject,cliente_id:41,auth_id:3,referencia:ref(),
        ...(arm157?{vendedor_id:tecnico}:{}),revision,alta_verificada:1,condiciones_verificadas:1,primera_verificada:1,comprobada:Date.now()-1000,vence:Date.now()+3600000});
      assert.equal(result,revocar?'revocada':'verificada');
    }finally{cx.release()}
  };
  await dictamen(1);
  if(arm157){
    // Identificadores de prueba. El 1 corresponde a un vendedor humano y el 902 no está habilitado.
    for(const otro of [1,902]){
      await pool.execute('UPDATE clientes SET vendedor_id=? WHERE id=41',[otro]);
      await retenido(403,'ACCOUNT');
      const [[unchanged]]=await pool.query('SELECT vendedor_id FROM clientes WHERE id=41');
      assert.equal(unchanged.vendedor_id,otro);
    }
    await pool.execute('UPDATE clientes SET vendedor_id=? WHERE id=41',[tecnico]);
    trace('Cliente con vendedor humano o identificador ajeno retenido. Conserva los 20 códigos sin reasignar la cuenta, emitir pedido ni generar acuse.');
  }else{
    await retenido(409,'CHECK');
    trace('Primera compra ARM. El esquema que exige vendedor bloquea la operación. Se conservan los 20 códigos, sin asignación, pedido ni acuse.');
    // Modelo compatible para 1.5.6 únicamente, sin cambios en ninguna base real.
    await pool.query('ALTER TABLE pedido_preliminar MODIFY vendedor_id INT NULL, MODIFY cliente_id INT NULL');
  }
  const [[none]]=await pool.query('SELECT COUNT(*) n FROM pedido_preliminar');
  assert.equal(Number(none.n),0);
  await armPost(command('bind',{accountId:39}),403);
  await dictamen(2,true);
  await retenido(403,'ACCOUNT');
  await dictamen(3);
  await pool.execute('UPDATE arm_altas_verificadas SET ventas=0 WHERE prospecto_id=?',[capture.prospectId]);
  await retenido(403,'ACCOUNT');
  await pool.execute('UPDATE arm_altas_verificadas SET ventas=1 WHERE prospecto_id=?',[capture.prospectId]);
  const [legacy]=await pool.execute('INSERT INTO pedido_preliminar (cliente_id,vendedor_id,prospecto_id) VALUES(NULL,?,?)',[tecnico,capture.prospectId]);
  await retenido(409,'LEGACY');
  const [clean]=await pool.execute('DELETE FROM pedido_preliminar WHERE id=? AND cliente_id IS NULL AND vendedor_id <=> ? AND prospecto_id=?',[legacy.insertId,tecnico,capture.prospectId]);
  assert.equal(clean.affectedRows,1);
  trace('Habilitación retenida sin dictamen o sin verificación comercial. Un preliminar anterior pendiente de conciliación impide duplicar el pedido.');
  await armPost(bind);await armPost(bind);
  await comprobarEtapa(armPost,command,'habilitada',41);
  const [queue]=await pool.execute('SELECT etapa,proxima_accion,convertido,vendedor_id FROM arm_bandeja WHERE prospecto_id=?',[capture.prospectId]);
  assert.deepEqual(queue,[{etapa:'habilitada',proxima_accion:'retomar_seleccion',convertido:0,vendedor_id:null}]);
  trace(arm157?'Alta con vendedor técnico 901 en esquema obligatorio. Vínculo reintentado sin pase de cartera ni conversión comercial.':
    'Alta sintética posterior a la solicitud y vínculo reintentado con cliente nuevo sin vendedor. Seguimiento activo y sin conversión comercial.');
}
async function run({origin,account,password,pool,crearCuenta}){
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const endpoint='/api/invitado/seleccion',secret=process.env.GUEST_ARM_SECRET;
  const count=async()=>Number((await pool.query('SELECT COUNT(*) n FROM pedido_preliminar'))[0][0].n);
  const armPost=(payload,status=200,signing=secret)=>signedRequest(arm.signed(payload,signing),status,payload.action);
  const signedRequest=(config,status,action)=>new Promise((resolve,reject)=>{
    const request=https.request(origin+'/api/invitado/arm',{method:'POST',headers:config.headers,rejectUnauthorized:false,agent:false},res=>{
      const chunks=[];
      res.on('data',x=>chunks.push(x));res.on('end',()=>{
        try{
          const body=JSON.parse(Buffer.concat(chunks).toString());
          assert.equal(res.statusCode,status,'ARM '+action+' respondió '+res.statusCode+' '+(body.code||''));
          resolve(body);
        }catch(err){reject(err)}
      });
    });
    request.on('error',reject);request.end(config.body);
  });
  const ids={series:ref(),subject:ref(),revision:2};
  if(arm156)ids.capture={prospectId:501,commerce:ref(),origin:'campana',originRef:ref()};
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  let stage='emisión',foreign=0,errors=0;
  const pages=[];
  const create=async(width)=>{
    const ctx=await browser.newContext({viewport:{width,height:width>600?860:844},ignoreHTTPSErrors:true,serviceWorkers:'block',hasTouch:width<=420});
    await ctx.route('**/*',r=>{
      if(new URL(r.request().url()).origin!==origin){foreign++;return r.abort()}
      return r.continue();
    });
    const p=await ctx.newPage();pages.push(p);
    p.setDefaultTimeout(8000);p.on('pageerror',()=>errors++);
    return p;
  };
  const btn=(p,name)=>p.getByRole('button',{name,exact:true});
  const qty=(p,sku)=>p.getByLabel('Cantidad de '+sku,{exact:true});
  const capture=async(p,file)=>{
    await p.evaluate(()=>window.scrollTo(0,0));
    await p.evaluate(()=>document.fonts.ready);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Desborde horizontal');
    await p.screenshot({path:path.join(__dirname,file+'.png'),animations:'disabled'});
  };
  const login=async p=>{
    await p.getByLabel('CUIT o DNI').fill(account);
    await p.getByLabel('Contraseña').fill(password);
    await btn(p,'Ingresar').click();
  };
  const post=async(p,body,status=200)=>{
    const result=await p.evaluate(async data=>{
      const r=await fetch('/api/invitado/seleccion',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      return [r.status,await r.json()];
    },body);
    assert.equal(result[0],status,'Tienda '+body.action+' respondió '+result[0]+' '+(result[1].code||''));
    return result[1];
  };
  const itemsOf=items=>items.map(({sku,cantidad})=>({sku,cantidad}));
  try{
    const initial=arm.issue({...ids,revision:1,items:initialItems});
    await armPost(initial,403,randomBytes(32));
    await armPost({...initial,items:[...initial.items,initial.items[0]]},400);
    await armPost({...initial,items:[initial.items[0],initial.items[0]]},400);
    // Reproducir la interfaz de los dos PDF generados por el ARM 1.25.1 con datos de ensayo.
    const replay=async revision=>{
      const checked=structuredClone(require('./arm/documento-'+revision+'.json'));
      const start=Date.now();
      Object.assign(checked.cat,{start,until:start+3600000,listId:'c'.repeat(64)});
      const snapshot=arm.capture({...ids,revision,requested:true,verifiedChat:true,recipient:'SIM-LOCAL',cat:checked.cat});
      let issued;
      const outgoing=await arm.attach({origin,secret,checked,snapshot,transport:async (path,opt)=>{
        assert.equal(path,'/api/invitado/arm');
        assert.deepEqual(JSON.parse(opt.body).items,require('./arm/selecciones.json')[revision===1?'initialItems':'finalItems']);
        issued=await signedRequest(opt,200,'issue');return issued;
      }});
      const doc=JSON.parse(outgoing.payload).document;
      assert.equal(doc.id,'123456');assert.equal(doc.caption,outgoing.text);
      assert.equal(issued.url,doc.caption.split('\n').at(-1));
      if(arm156)assert(![ids.capture.commerce,ids.capture.originRef,ids.subject,ids.series,'ARM_CAPTACION_DIGITAL']
        .some(value=>outgoing.payload.includes(value)),'El mensaje no debe incluir los identificadores internos.');
      return {...issued,linkInDocument:doc.caption.split('\n').at(-1)};
    };
    await pool.execute("UPDATE ensayo_stock SET fisico=2 WHERE sku='PROTEC18'");
    await armPost(initial,409);
    await pool.execute("UPDATE ensayo_stock SET fisico=22 WHERE sku='PROTEC18'");
    trace('Un agotado entre la cotización y el enlace detiene la emisión completa.');
    if(arm156){
      const register=arm.command('register',{...ids,revision:1});
      for(let i=0;i<2;i++){
        const {opportunity}=await armPost(register);
        assert.equal(opportunity.captor,'ARM_CAPTACION_DIGITAL');
        assert.equal(opportunity.stage,'prospecto');
        assert.equal(opportunity.converted,false);
      }
      const [[drafts]]=await pool.query('SELECT COUNT(*) n FROM carrito_wa_borradores');
      assert.equal(Number(drafts.n),0);
      assert.equal(await count(),0);
      trace('Captación digital previa al carrito. Reintento de registro sin crear borradores, pedidos ni conversiones.');
    }
    const first=await replay(1);
    const latest=await replay(2);
    assert.notEqual(first.url,latest.url);
    assert.equal((await armPost(arm.issue(ids))).url,latest.url);
    const command=(a,args={})=>arm.command(a,{...ids,...args});
    if(arm156){
      assert.equal((await armPost(arm.issue({...ids,capture:{...ids.capture,originRef:ref()}}),409)).code,'CHECK');
      assert.equal((await armPost(arm.issue({...ids,series:ref(),capture:{...ids.capture,prospectId:502}}),409)).code,'CHECK');
      await comprobarEtapa(armPost,command,'prospecto');
      const [opp]=await pool.query('SELECT prospecto_id,comercio,captador,origen,origen_ref,canal FROM arm_oportunidades');
      assert.deepEqual(opp,[{prospecto_id:501,comercio:ids.capture.commerce,captador:'ARM_CAPTACION_DIGITAL',
        origen:'campana',origen_ref:ids.capture.originRef,canal:'whatsapp'}]);
      trace('Una oportunidad por comercio. El captador ARM conserva el origen de campaña y el canal WhatsApp pese a cambios y reintentos.');
    }
    await armPost(initial,409);
    const link=latest.linkInDocument;
    assert.equal(link,latest.url);
    const key=link.split('#')[1];
    const p=await create(390);
    await p.goto(first.url);
    await p.getByText('Enlace no disponible',{exact:true}).waitFor();
    await p.goto('about:blank');
    await p.goto(link);
    await btn(p,'Verificar código').waitFor();
    assert.equal(await p.locator('article').count(),0);
    trace('ARM → propuesta firmada. Se rechazan 21 líneas, duplicados y firma ajena. La revisión 2 reemplaza a la 1. Vista previa sin productos.');
    stage='verificación y alta';
    const {code}=await armPost(command('code'));
    await armPost(command('code'),429);
    await post(p,{ref:key,action:'verify',code:'00000000'},401);
    await p.getByLabel('Código de WhatsApp').fill(code);
    await btn(p,'Verificar código').click();
    await btn(p,'Solicitar alta').waitFor();
    await post(p,{ref:key,action:'verify',code},401);
    await post(p,{ref:key,action:'review',version:1},403);
    const original=await post(p,{ref:key,action:'open'});
    assert.deepEqual(original.items,require('./arm/selecciones.json').finalItems);
    assert.equal(await p.locator('article').count(),20);
    await p.getByText('20 códigos · 83 unidades').waitFor();
    await p.getByText('USD 205,00',{exact:true}).waitFor();
    await capture(p,'01-movil');
    await qty(p,'PROTEC20').scrollIntoViewIfNeeded();
    await btn(p,'Ver resumen').click();
    await qty(p,'PROTEC20').fill('7');
    await btn(p,'Guardar cambios').click();await p.getByText('Cambios guardados.').waitFor();
    const stale=await post(p,{ref:key,action:'save',version:1,items:itemsOf(finalItems)},409);
    assert.equal(stale.code,'STALE');
    await armPost(arm.issue({...ids,revision:3}),409);
    await btn(p,'Solicitar alta').click();await p.getByText(/Alta solicitada/).waitFor();
    assert.equal((await armPost(command('status'))).signup,true);
    assert.equal(await count(),0);
    trace('Móvil 390 px. Los 20 códigos coinciden con el PDF. Verificación única en el chat simulado, edición guardada, cambio obsoleto rechazado, alta solicitada sin pedido.');
    stage='alta y recuperación en otro equipo';
    if(arm156)await verificarAlta({pool,ids,armPost,command,crearCuenta});
    else{
      await armPost(command('bind',{accountId:39}),403);
      await armPost(command('bind',{accountId:37}));
    }
    await post(p,{ref:key,action:'open'},401);
    const desktop=await create(1360);
    await desktop.goto(link);await btn(desktop,'Ingresar').waitFor();
    assert.equal(await desktop.locator('article').count(),0);
    await login(desktop);
    await btn(desktop,'Revisar pedido').waitFor();
    assert.equal(await qty(desktop,'PROTEC20').inputValue(),'7');
    await qty(desktop,'PROTEC20').fill('6');await btn(desktop,'Guardar cambios').click();
    await desktop.getByText('Cambios guardados.').waitFor();
    let draft=await post(desktop,{ref:key,action:'open'});
    assert.deepEqual(draft.items,original.items);
    assert.equal(draft.account,true);assert.equal(await count(),0);
    const other=await armPost(arm.issue({series:ref(),subject:ref(),revision:2,accountId:38}));
    await post(desktop,{action:'open',ref:other.url.split('#')[1]},401);
    await post(desktop,{action:'login',ref:other.url.split('#')[1],cuil:account,password},404);
    trace('Se recuperan las 20 líneas y la edición en otro navegador después del alta verificada. Otro titular no ve la propuesta.');
    stage='dos ediciones simultáneas';
    const competing=[7,8].map(n=>({action:'save',ref:key,version:draft.version,
      items:itemsOf(draft.items).map(r=>r.sku==='PROTEC20'?{...r,cantidad:n}:r)}));
    const statuses=await desktop.evaluate(changes=>Promise.all(changes.map(async body=>{
      const r=await fetch('/api/invitado/seleccion',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      return r.status;
    })),competing);
    assert.deepEqual(statuses.sort(),[200,409]);
    const winner=await post(desktop,{action:'open',ref:key});
    assert.equal(winner.version,draft.version+1);
    assert([7,8].includes(winner.items[19].cantidad));
    draft=await post(desktop,{action:'save',ref:key,version:winner.version,items:itemsOf(finalItems)});
    assert.deepEqual(draft.items,original.items);
    trace('Dos ediciones simultáneas. Una aceptada, la otra retenida por conflicto. Sin pérdida silenciosa.');
    stage='combinar dos carritos';
    const prior={cartId:ref(),until:Date.now()+3600000,items:[{sku:'PROTEC20',cantidad:4}]};
    await desktop.evaluate(cart=>sessionStorage.setItem('cpf.invitado.v1',JSON.stringify(cart)),prior);
    await desktop.reload();await btn(desktop,'Combinar').click();
    assert(await btn(desktop,'Ver combinación').isDisabled());
    await desktop.getByLabel('Elegí la cantidad de PROTEC20').selectOption('sum');
    await btn(desktop,'Ver combinación').click();
    assert.equal(await qty(desktop,'PROTEC20').inputValue(),'10');
    await btn(desktop,'Descartar cambios').click();
    assert.equal(await qty(desktop,'PROTEC20').inputValue(),'6');
    assert.deepEqual(await desktop.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1'))),prior);
    await btn(desktop,'Usar la propuesta').click();
    trace('Combinar exige resolver la coincidencia. Sumar 6 + 4 y cancelar conserva el original y la selección cotizada.');
    stage='diferencias por renglón';
    await change(pool,true);
    await btn(desktop,'Revisar pedido').click();
    await desktop.getByText('Revisá estos cambios').waitFor();
    const review={action:'review',ref:key,version:draft.version};
    const diff=await post(desktop,review,409);
    const offers=process.env.GUEST_STOCK_V162==='1';
    assert.deepEqual(diff.differences,[{sku:'PROTEC01',kind:'price',unitCents:225},{sku:'PROTEC02',kind:'stock',...(offers?{offered:0}:{})}]);
    assert.deepEqual((await post(desktop,{ref:key,action:'open'})).items.slice(2),original.items.slice(2));
    await capture(desktop,'02-diferencias');
    if(offers)await btn(desktop,'Aplicar cantidades disponibles').click();
    await btn(desktop,'Aceptar precio de PROTEC01').click();
    if(!offers)await btn(desktop,'Quitar PROTEC02').click();
    await desktop.getByText('19 códigos · 79 unidades').waitFor();
    await btn(desktop,'Descartar cambios').click();
    assert.equal(await count(),0);
    const forged=itemsOf(finalItems);forged[0].unitCents=1;
    await post(desktop,{action:'save',ref:key,version:draft.version,items:forged},409);
    const accepted=itemsOf(finalItems).filter(x=>x.sku!=='PROTEC02');accepted[0].unitCents=225;
    const revised=await post(desktop,{action:'save',ref:key,version:draft.version,items:accepted});
    assert.deepEqual(revised.items.slice(1),original.items.slice(2));
    const below=await post(desktop,{...review,version:revised.version});
    assert.equal(below.totalCents,19625);assert.equal(below.minimumCents,20000);
    const minimum=await post(desktop,{ref:key,action:'confirm',proof:below.proof,expires:below.expires,version:revised.version},409);
    assert.equal(minimum.code,'MINIMUM');
    assert.equal(await count(),0);
    await change(pool,false);
    const restored=itemsOf(finalItems);restored[0].unitCents=200;
    draft=await post(desktop,{action:'save',ref:key,version:revised.version,items:restored});
    await post(desktop,{ref:key,action:'confirm',proof:below.proof,expires:below.expires,version:revised.version},409);
    assert.equal(await count(),0);
    await desktop.reload();await btn(desktop,'Revisar pedido').waitFor();
    trace('Precio arbitrario rechazado. Al aceptar el cambio y retirar la línea agotada, USD 196,25 bloquea la primera compra. Revisión vencida por edición descartada.');
    trace('Dos incidencias juntas. Cambio de USD 2,00 a 2,25 y otro SKU agotado. Las 18 líneas restantes se conservan sin sustitución.');
    stage='revisión y corte';
    await btn(desktop,'Revisar pedido').click();await btn(desktop,'Confirmar pedido').waitFor();
    await desktop.getByText('USD 205,00',{exact:true}).waitFor();await capture(desktop,'03-revision');
    assert.equal(await count(),0);
    let saved=false,requestBody;
    await desktop.route('**'+endpoint,async r=>{
      const body=r.request().postDataJSON();
      if(body.action!=='confirm')return r.continue();
      requestBody=body;
      const result=await r.fetch({maxRetries:0});
      if(result.status()!==200)return r.fulfill({response:result});
      saved=true;return r.abort('failed');
    });
    await btn(desktop,'Confirmar pedido').click();
    await btn(desktop,'Comprobar mi pedido').waitFor();
    assert(saved);assert.equal(await count(),1);
    await desktop.unroute('**'+endpoint);
    await p.reload();await login(p);
    await p.getByText(/Pedido recibido · Nº/).waitFor();
    await capture(p,'04-recuperado');
    const recovered=await post(p,{ref:key,action:'open'});
    assert(recovered.orderId>0);
    await btn(desktop,'Comprobar mi pedido').click();await desktop.getByText(/Pedido recibido · Nº/).waitFor();
    const repeated=await Promise.all([post(p,requestBody),post(desktop,requestBody)]);
    assert(repeated.every(x=>x.orderId===recovered.orderId));
    assert.equal((await armPost(command('status'))).received,true);
    const [orders]=await pool.query('SELECT id,cliente_id,vendedor_id FROM pedido_preliminar');
    const clienteId=arm156?41:37;
    assert.deepEqual(orders,[{id:recovered.orderId,cliente_id:clienteId,vendedor_id:arm156?tecnico:1}]);
    const [ack]=await pool.query('SELECT pedido_id, cliente_id FROM carrito_invitado_acuses');
    assert.deepEqual(ack,[{pedido_id:recovered.orderId,cliente_id:clienteId}]);
    const [detail]=await pool.query('SELECT pedido_preliminar_id,articulo_codigo_interno AS sku,cantidad_solicitada AS cantidad,precio_unitario FROM pedido_preliminar_detalle ORDER BY sku');
    assert.deepEqual(detail.map(row=>[row.pedido_preliminar_id,row.sku,row.cantidad,Math.round(Number(row.precio_unitario)*100)]),
      finalItems.map(row=>[recovered.orderId,row.sku,row.cantidad,row.unitCents]));
    assert.equal(detail.reduce((a,r)=>a+r.cantidad,0),83);
    assert.equal(detail.reduce((a,r)=>a+Math.round(Number(r.precio_unitario)*100)*r.cantidad,0),20500);
    if(arm156){
      await comprobarEtapa(armPost,command,'pedido_preliminar',41,recovered.orderId);
      const [registered]=await pool.query('SELECT id,vendedor_id FROM clientes WHERE prospecto_id=501');
      assert.deepEqual(registered,[{id:41,vendedor_id:tecnico}]);
      const [queue]=await pool.query('SELECT etapa,convertido,cliente_id,pedido_id,vendedor_id FROM arm_bandeja WHERE prospecto_id=501');
      assert.deepEqual(queue,[{etapa:'pedido_preliminar',convertido:0,cliente_id:41,pedido_id:recovered.orderId,vendedor_id:null}]);
      if(arm157){
        const [cierres]=await pool.query('SELECT pedido_id,cliente_id,vendedor_tecnico_id,captador FROM arm_cierres');
        assert.deepEqual(cierres,[{pedido_id:recovered.orderId,cliente_id:41,vendedor_tecnico_id:901,captador:'ARM_CAPTACION_DIGITAL'}]);
        await pool.execute('UPDATE pedido_preliminar SET vendedor_id=1 WHERE id=?',[recovered.orderId]);
        assert.equal((await post(desktop,{action:'open',ref:key},409)).code,'CHECK');
        await pool.execute('UPDATE pedido_preliminar SET vendedor_id=901 WHERE id=?',[recovered.orderId]);
        assert.equal(await count(),1);
        trace('El acuse rechaza el cambio de vendedor del preliminar y evita duplicar el pedido.');
        trace('Respuesta perdida y reintentos desde dos dispositivos. Captador ARM y vendedor técnico 901. Un preliminar, un cierre y un acuse, 20/20 líneas, 83 unidades, USD 205,00. Sin pago, conversión comercial ni vendedor de cartera.');
      }else trace('Respuesta perdida y reintentos desde dos dispositivos. Un cliente nuevo sin vendedor, un preliminar y un acuse, 20/20 líneas, 83 unidades, USD 205,00. Sin pago ni conversión comercial.');
    }else trace('Respuesta perdida después de guardar. Acuse recuperado en el móvil. Reintentos desde ambos equipos. Un único preliminar, titular y vendedor correctos, 20/20 líneas, 83 unidades, USD 205,00.');
    stage='vencimiento y renovación';
    await pool.execute("UPDATE carrito_wa_borradores SET estado=JSON_SET(estado,'$.expires',1) WHERE serie=?",[ids.series]);
    await post(desktop,{action:'open',ref:key},404);
    const renew=await armPost(command('renew',{generation:1}));
    assert.notEqual(renew.url,link);
    await post(desktop,{action:'open',ref:key},404);
    await desktop.goto('about:blank');await desktop.goto(renew.url);
    await login(desktop);await desktop.getByText(/Pedido recibido · Nº/).waitFor();
    await armPost(command('revoke'));
    await post(desktop,{action:'open',ref:renew.url.split('#')[1]},404);
    assert.equal(await count(),1);assert.equal(errors,0);assert.equal(foreign,0);
    trace('Enlace vencido, renovación, recuperación del mismo acuse y revocación. Sin solicitudes a servicios externos.');
    if(process.env.GUEST_PENDING_V158==='1'){
      stage='pedido como invitado desde WhatsApp';
      await require('../arm158/whatsapp.cjs').run({origin,pool,armPost,create,post,btn,capture});
    }
    if(process.env.NEXT_PUBLIC_GUEST_DESIGNS_V158==='1'){
      stage='carrusel por diseño';
      await require('../arm158/carrusel.cjs').run({page:await create(390),origin,pool});
    }
    if(process.env.GUEST_PENDING_V158==='1'){
      stage='pedido como invitado desde tienda';
      await require('../arm158/web.cjs').run({page:await create(390),origin,pool});
      if(process.env.GUEST_NOTICES_V163==='1'){
        stage='activación y consulta de pedidos';
        await require('../access163/web.cjs').run({create,pool,origin});
      }
    }
    assert.equal(errors,0);assert.equal(foreign,0);
  }catch(err){
    console.error('Etapa interrumpida',stage,err.name,(err.stack||'').split('\n').map(l=>l.match(/(ensayo|web|whatsapp|carrusel|simular-erp|verificar-ficha|solicitado|validar)\.cjs:\d+:\d+/)?.[0]).filter(Boolean));
    if(err.message?.startsWith('ARM ')||err.message?.startsWith('Tienda '))console.error(err.message.split('\n')[0].slice(0,120));
    for(const p of pages)console.error('Pantalla de ensayo',await p.locator('body').innerText({timeout:1000}).then(s=>s.slice(0,245)).catch(()=>'-'));
    throw Error('Falló la prueba en '+stage);
  }finally{await browser.close()}
}
module.exports={seed,run};
