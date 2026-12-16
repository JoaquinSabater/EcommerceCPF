'use strict';
// 1.6.5 · Cliente habilitado que vuelve con un enlace de prospecto. Sólo lazo local.
const assert=require('node:assert/strict'),https=require('node:https');
const {randomBytes}=require('node:crypto'),bcrypt=require('bcryptjs');
const arm=require('../whatsapp/arm/index.cjs');
const {laboratorio}=require('../arm1510/solicitado.cjs');

function send(origin,payload){
  const {headers,body}=arm.signed(payload,process.env.GUEST_ARM_SECRET);
  return new Promise((resolve,reject)=>{
    const req=https.request(origin+'/api/invitado/arm',{method:'POST',headers,rejectUnauthorized:false,agent:false},res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>{
        try{
          assert.equal(res.statusCode,200);
          resolve(JSON.parse(Buffer.concat(chunks).toString()));
        }catch(e){reject(e)}
      });
    });
    req.on('error',reject);req.end(body);
  });
}

module.exports=async({origin,pool,sql,makePage,button,signIn,second,snapshot,verifyOrder,capture,inspect})=>{
  await laboratorio(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const ref=()=>randomBytes(16).toString('hex');
  const ids={series:ref(),subject:ref(),revision:1,capture:{prospectId:504,commerce:ref(),origin:'campana',originRef:ref()}};
  const command=action=>send(origin,arm.command(action,ids));
  await sql("UPDATE clientes SET cuit_dni=?,email='cuenta37@local.invalid' WHERE id=37",[second.cuit]);
  await sql('UPDATE clientes_auth SET password_hash=? WHERE cliente_id=37',[await bcrypt.hash(second.password,8)]);
  const {opportunity}=await command('register');
  assert.equal(opportunity.stage,'prospecto');
  // El CRM tiene al comienzo un CUIT distinto. Debe rectificarse antes de vincular.
  const {insertId:crm}=await sql(`INSERT INTO prospectos(cuit,email,telefono,vendedor_id,provincia_id,convertido)
    VALUES ('30-00000332-4','cuenta37@local.invalid','1100000331',901,101,0)`);
  assert(Number.isSafeInteger(crm)&&crm>0);
  await sql('INSERT INTO arm_mapa_crm(prospecto_id,crm_id) VALUES(504,?)',[crm]);
  const before=await snapshot();
  const {url}=await send(origin,arm.issue(ids));
  assert.equal(new URL(url).origin,origin);
  const p=await makePage(390);
  const btn=name=>button(p,name);
  const post=(url,body)=>p.evaluate(async({url,body})=>{
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  },{url,body});
  const endpoint='/api/invitado/seleccion',login='/api/invitado/cuenta';
  const claim={action:'useAccount',ref:new URL(url).hash.slice(1),version:1};
  const queue=async active=>{
    const original=await sql('SELECT prospecto_id FROM arm_bandeja WHERE prospecto_id=504');
    assert.deepEqual(original,[{prospecto_id:504}]);
    assert.deepEqual(await sql('SELECT prospecto_id FROM arm_bandeja_165 WHERE prospecto_id=504'),active?original:[]);
  };
  const rejected=async(action='useAccount')=>{
    const res=await post(endpoint,{...claim,action});
    assert.equal(res.status,403);
    assert.equal(res.data.code,'ACCOUNT');
    const status=await command('status');
    assert.equal(status.bound,false);
    assert.equal(status.signup,false);
    await queue(true);
    assert.deepEqual(await snapshot(),before);
  };
  await p.goto(url);
  await btn('Verificar código').waitFor();
  const {code}=await command('code');
  await p.getByLabel('Código de WhatsApp').fill(code);
  await btn('Verificar código').click();
  await btn('Comprar como invitado').waitFor();
  await rejected(); // El código de WhatsApp por sí solo no habilita la cuenta.
  assert.equal((await post(login,{action:'login',...second})).status,200);
  await rejected(); // La contraseña por sí sola no corrige una discrepancia con el CRM.
  await rejected('signup'); // La cuenta activa tampoco debe generar una solicitud de alta.
  assert.equal((await post(login,{action:'logout'})).status,200);
  const corrected=second.cuit.replace(/^(\d{2})(\d{8})(\d)$/,'$1-$2-$3');
  await sql('UPDATE prospectos SET cuit=? WHERE id=?',[corrected,crm]);
  await btn('Comprar como invitado').click();
  await p.getByRole('heading',{name:'Datos para tu pedido',exact:true}).waitFor();
  await btn('¿Ya sos cliente? Ingresá').click();
  const [linked]=await Promise.all([p.waitForResponse(r=>r.url()===origin+endpoint&&r.request().postDataJSON().action==='useAccount'),
    signIn(p,{credentials:second})]);
  assert.equal(linked.status(),200);
  await queue(false);
  await p.getByText('20 códigos · 83 unidades',{exact:true}).waitFor();
  await btn('Revisar pedido').click();
  await btn('Confirmar pedido').waitFor();
  await p.getByText('USD 205,00',{exact:true}).waitFor();
  assert.deepEqual(await snapshot(),before);
  for(const width of [320,1280,390]){
    await p.setViewportSize({width,height:880});
    await btn('Mi cuenta · Sesión iniciada').waitFor();
    await inspect(p);
  }
  await capture(p,'45-revision-whatsapp-cuenta');
  await btn('Confirmar pedido').click();
  await p.getByRole('heading',{name:/Pedido recibido · Nº/}).waitFor();
  const id=await verifyOrder(37,before);
  await p.reload();
  await p.getByText('Pedido recibido · Nº '+id,{exact:true}).waitFor();
  assert.equal(await verifyOrder(37,before),id);
  assert.deepEqual(await sql('SELECT vendedor_id,prospecto_id FROM clientes WHERE id=37'),[{vendedor_id:1,prospecto_id:null}]);
  assert.deepEqual(await sql('SELECT pedido_id FROM arm_cierres WHERE cliente_id=37 OR prospecto_id=504'),[]);
  assert.equal((await command('status')).received,true);
  await queue(false);
  await p.context().close();
  console.log('PASS · Cuenta 1.6.5 · WhatsApp simulado. Código solo y CUIT discordante bloqueados. Con contraseña y CUIT coincidente, 20 SKU, 83 unidades y USD 205 en la cuenta original. Reapertura sin duplicar, sin captación nueva y con dos avisos preparados.');
};
