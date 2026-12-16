'use strict';
// 1.6.11 · Tienda compilada, Chrome, sesión HTTPS y MySQL temporales. ERP y WhatsApp simulados.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {randomBytes}=require('node:crypto');
const bcrypt=require('bcryptjs');
const {chromium}=require('playwright');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {foto}=require('../integral/rapido.cjs');
const arm=require('../whatsapp/arm/index.cjs');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const lines=finalItems.map(({sku,cantidad,title,unitCents:cents})=>({
  sku,cantidad,title,description:title,brand:'Muestra',model:sku,step:1,cents,subtotal:cantidad*cents
}));
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const cart=p=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1')));
const random=()=>randomBytes(16).toString('hex');
const read=file=>fs.readFileSync(file,'utf8');
const post=(p,origin,route,action)=>p.waitForResponse(r=>r.request().method()==='POST'&&
  r.url()===origin+'/api/invitado/'+route&&(!action||r.request().postDataJSON().action===action));

exports.install=async({pool,tmp})=>{
  await laboratorio(pool);
  assert.equal(process.env.GUEST_REPLICA_V1610,'1');
  assert.equal(process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610,'1');
  assert.equal(path.dirname(tmp),path.resolve(__dirname,'../integral'));
  assert.match(path.basename(tmp),/^prueba-[a-zA-Z0-9_-]+$/);
  assert.equal(fs.statSync(tmp).mode&0o077,0);
  const sql=read(path.join(__dirname,'control.sql')).replace(/^\s*--[^\n]*/gm,'').trim();
  assert.match(sql,/^CREATE TABLE [^;]+;$/i);
  await pool.query(sql);
  // Las dos compras previas y su habilitación son premisas del doble, no dictámenes de la tienda.
  await pool.execute("INSERT INTO clientes(id,habilitado,razon_social,vendedor_id,cuit_dni,nombre,apellido,email,telefono) VALUES(41,1,'Prueba digital',901,'30000003316','Cliente','Sintético','digital@local.invalid','')");
  await pool.execute('INSERT INTO clientes_auth(id,cliente_id) VALUES(3,41)');
  await pool.execute("UPDATE clientes SET cuit_dni='30000003308' WHERE id=38");
  const bridge=path.join(tmp,'flujo-doble.cjs');
  fs.copyFileSync(path.join(__dirname,'flujo-doble.cjs'),bridge,fs.constants.COPYFILE_EXCL);
  process.env.GUEST_ERP_1610_BRIDGE=bridge;
  process.env.GUEST_ERP_1611_EVENTS=bridge;
};

async function link(origin,customerId){
  const payload=arm.issue({series:random(),subject:random(),accountId:customerId,revision:1});
  const {headers,body}=arm.signed(payload,process.env.GUEST_ARM_SECRET);
  const data=await new Promise((resolve,reject)=>{
    const req=https.request(origin+'/api/invitado/arm',{method:'POST',headers,rejectUnauthorized:false,agent:false},res=>{
      let out='';
      res.on('data',c=>out+=c);
      res.on('end',()=>{
        try{
          const data=JSON.parse(out);
          assert.equal(res.statusCode,200,'No se emitió el enlace · '+(data.code||res.statusCode));
          resolve(data);
        }catch(e){reject(e)}
      });
    });
    req.on('error',reject);req.end(body);
  });
  const url=new URL(data.url);
  assert.equal(url.origin,origin);
  assert.match(url.hash,/^#[0-9a-f]{64}$/);
  return url;
}

async function signIn(p,origin,{cuit,password}){
  await p.goto(origin+'/invitado');
  await button(p,'Ingresar a mi cuenta').click();
  const form=p.locator('[data-account-dialog]');
  await form.locator('input[name=cuit]').fill(cuit);
  await form.locator('input[name=password]').fill(password);
  const [res]=await Promise.all([post(p,origin,'cuenta','login'),form.locator('button[type=submit]').click()]);
  assert.equal(res.status(),200);
  assert.deepEqual(await res.json(),{signedIn:true});
  await button(p,'Mi cuenta · Sesión iniciada').waitFor();
}

async function quick(p){
  await p.locator('[data-browse-total]').waitFor();
  await button(p,'Pedido rápido').click();
  await button(p.locator('.browse'),'Protectores').click();
  for(const {sku,cantidad} of items){
    const qty=p.locator('[data-quick-sku="'+sku+'"] input');
    await qty.fill(String(cantidad));
    await qty.press('Enter');
  }
  const saved=await cart(p);
  assert.deepEqual(saved.items,items);
  return saved.cartId;
}

exports.run=async({pool,tmp,origin})=>{
  await laboratorio(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const sql=async(q,v=[])=>(await pool.execute(q,v))[0];
  const snapshot=async()=>sql(`SELECT
    (SELECT COUNT(*) FROM clientes) clientes, (SELECT COUNT(*) FROM clientes_auth) accesos,
    (SELECT COUNT(*) FROM prospectos) prospectos, (SELECT COUNT(*) FROM pedidos) pedidos,
    (SELECT COUNT(*) FROM pedido_preliminar) preliminares, (SELECT COUNT(*) FROM carrito_invitado_acuses) acuses,
    (SELECT COUNT(*) FROM carrito_recompra_acuses) recompras, (SELECT COUNT(*) FROM arm_cierres) captaciones,
    (SELECT COUNT(*) FROM arm_oportunidades) oportunidades, (SELECT SUM(comprometido) FROM ensayo_stock) reservas,
    (SELECT COUNT(*) FROM arm_solicitudes) altas, (SELECT COUNT(*) FROM carrito_cuenta_avisos) avisos`);
  const before=await snapshot();
  const browser=await chromium.launch({executablePath:process.env.CHROME_TEST_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check']});
  const violations=[];
  let stage='inicio',orderId=7000;
  const cases=[];
  try{
    for(const customerId of [38,41]){
      const [customer]=await sql('SELECT vendedor_id seller,cuit_dni cuit FROM clientes WHERE id=?',[customerId]);
      const digital=customer.seller===901;
      assert.equal(customer.seller,customerId===38?1:901);
      const password=random();
      const updated=await sql('UPDATE clientes_auth SET password_hash=? WHERE cliente_id=?',[await bcrypt.hash(password,8),customerId]);
      assert.equal(updated.affectedRows,1);
      for(const wa of [false,true]){
        const code=(wa?'whatsapp':'web')+(digital?'-arm':'-humano');
        const lose=wa===digital;
        stage=code+' · login';
        const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:wa?390:1280,height:880},hasTouch:wa});
        await context.route('**/*',r=>{
          const req=r.request(),url=new URL(req.url());
          if(url.origin===origin&&url.pathname!=='/api/auth/login'&&!url.href.includes(password)&&!url.href.includes(customer.cuit))return r.continue();
          if(url.origin==='https://res.cloudinary.com'&&req.resourceType()==='image'&&req.method()==='GET'&&!url.search)
            return r.fulfill({contentType:'image/svg+xml',body:foto(url.pathname)});
          violations.push('Destino inesperado');
          return r.abort();
        });
        const p=await context.newPage();
        p.setDefaultTimeout(15000);
        p.on('pageerror',e=>violations.push(e.name));
        // La sesión llega únicamente por el evento real de la tienda.
        const scenarioPath=path.join(tmp,'escenario.json');
        fs.writeFileSync(scenarioPath,JSON.stringify({customerId,code}),{mode:0o600});
        await signIn(p,origin,{cuit:customer.cuit,password});
        stage=code+' · selección';
        const url=wa?await link(origin,customerId):null;
        const ref=wa?url.hash.slice(1):await quick(p);
        const sessions=await sql('SELECT LOWER(HEX(huella)) session FROM carrito_sesion_165 WHERE cliente_id=? AND vence>?',[customerId,Date.now()]);
        assert.equal(sessions.length,1);
        const scenario={code,wa,ref,items,lines,customerId,orderId:++orderId,lose};
        assert.equal(JSON.parse(read(path.join(tmp,code+'.vinculo'))).hash,
          require('node:crypto').createHash('sha256').update(sessions[0].session).digest('hex'));
        fs.writeFileSync(scenarioPath,JSON.stringify(scenario),{mode:0o600});
        const log=path.join(tmp,code+'.log'),receipt=path.join(tmp,code+'.acuse');
        const steps=()=>fs.existsSync(log)?read(log).trim().split('\n'):[];
        stage=code+' · sesión y apertura';
        const [status]=await Promise.all([post(p,origin,'cuenta','status'),wa?p.goto(url.href):p.reload()]);
        assert.equal(status.status(),200);
        assert.deepEqual(await status.json(),{signedIn:true});
        await button(p,'Mi cuenta · Sesión iniciada').waitFor();
        if(wa)await p.getByText('20 códigos · 83 unidades',{exact:true}).waitFor();
        else await p.locator('[data-browse-total]').waitFor();
        assert(steps().includes('cuenta'));
        assert.equal(steps()[0],'login');
        if(wa)assert(steps().includes('link')&&steps().includes('estado'));
        assert(steps().every(s=>['login','cuenta','link','estado'].includes(s)),'Abrir una selección no debe cotizar ni enviar');
        stage=code+' · revisión';
        const [review]=await Promise.all([post(p,origin,wa?'seleccion':'revisar',wa?'review':undefined),
          button(p,wa?'Revisar pedido':'Revisar para confirmar').click()]);
        const quote=await review.json();
        assert.equal(review.status(),200,'Revisión rechazada · '+(quote.code||review.status()));
        assert.deepEqual([quote.totalCents,quote.minimumCents,quote.canConfirm],[20500,0,true]);
        assert.deepEqual(quote.lines.map(({sku,cantidad,cents})=>[sku,cantidad,cents]),lines.map(l=>[l.sku,l.cantidad,l.cents]));
        assert.equal(quote.lines.reduce((n,l)=>n+l.cantidad,0),83);
        await button(p,'Confirmar pedido').waitFor();
        await p.getByText('USD 205,00',{exact:true}).first().waitFor();
        assert.equal(fs.existsSync(receipt),false);
        assert.deepEqual(await snapshot(),before);
        stage=code+' · confirmación';
        const [confirm]=await Promise.all([post(p,origin,wa?'seleccion':'confirmar',wa?'confirm':undefined),button(p,'Confirmar pedido').click()]);
        const accepted=confirm.request().postDataJSON();
        assert.equal(accepted.accepted,true);
        assert(accepted.proof===quote.proof&&accepted.expires===quote.expires);
        const result=await confirm.json();
        assert.equal(fs.existsSync(receipt),true,'No hay acuse en el doble · '+(result.code||confirm.status()));
        assert.deepEqual(JSON.parse(read(receipt)),{orderId});
        const commercial=()=>steps().filter(s=>['revisar','review','confirmar','confirm'].includes(s));
        if(lose){
          stage=code+' · recuperación';
          assert.equal(result.code,'ERP_PENDING');
          const retry=button(p,wa?'Comprobar mi pedido':'Verificar envío anterior');
          await retry.waitFor();
          assert.equal(await button(p,'Confirmar pedido').count(),0);
          await p.reload();
          await button(p,'Mi cuenta · Sesión iniciada').waitFor();
          assert.equal(await button(p,'Confirmar pedido').count(),0);
          assert.equal(commercial().length,2,'La recarga no debe repetir la revisión ni el envío');
          if(!wa){
            await retry.waitFor();
            const [res]=await Promise.all([post(p,origin,'revisar','recover'),retry.click()]);
            const recovered=await res.json();
            assert.equal(res.status(),200,'No se pudo recuperar · '+(recovered.code||res.status()));
            assert.equal(recovered.orderId,orderId);
            assert.equal(recovered.recovered,true);
          }
        }else{
          assert.equal(confirm.status(),200);
          assert.equal(result.orderId,orderId);
          assert.equal(result.repeated,false);
        }
        await p.getByText('Pedido recibido · Nº '+orderId,{exact:true}).waitFor();
        const requests=commercial();
        if(lose)assert(steps().lastIndexOf('estado')>steps().indexOf(wa?'confirm':'confirmar'));
        const reviewAction=wa?'review':'revisar';
        assert.deepEqual(requests,[reviewAction,wa?'confirm':'confirmar']);
        assert.deepEqual(await snapshot(),before,'La tienda no debe duplicar efectos del ERP');
        assert.deepEqual(await sql('SELECT vendedor_id FROM clientes WHERE id=?',[customerId]),[{vendedor_id:customer.seller}]);
        assert.deepEqual(violations,[]);
        if(!wa)assert.equal(await cart(p),null);
        const signedOut=await p.evaluate(async()=> (await fetch('/api/invitado/cuenta',{method:'POST',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})})).status);
        assert.equal(signedOut,200);
        assert.equal(steps().at(-1),'logout');
        assert.equal((await sql('SELECT COUNT(*) n FROM carrito_sesion_165 WHERE cliente_id=?',[customerId]))[0].n,0);
        await context.close();
        cases.push(orderId);
        console.log('PASS · 1.6.11 · '+code+' · 20 SKU, 83 u, USD 205 · un envío al doble y '+(lose?'acuse recuperado tras corte':'acuse directo')+'.');
      }
    }
    assert.equal(new Set(cases).size,4);
    assert.deepEqual((await sql('SELECT acuse FROM carrito_envio_1610 WHERE estado=? ORDER BY acuse',['recorded'])).map(x=>Number(x.acuse)),cases);
    console.log('PASS · Cuatro acuses distintos en el doble. Sin cambios de vendedor, pedidos, reservas, captaciones ni avisos locales. Falta validar los efectos en el ERP real.');
  }catch(e){
    if(fs.existsSync(path.join(tmp,'fallo.log')))console.error(read(path.join(tmp,'fallo.log')).slice(0,160));
    const lines=(e.stack||'').split('\n').map(s=>s.match(/flujo\.cjs:\d+:\d+/)?.[0]).filter(Boolean);
    throw Error(stage+' · '+e.name+' · '+String(e.message).split('\n')[0].slice(0,120)+' · '+lines.join(' '));
  }finally{await browser.close()}
};
