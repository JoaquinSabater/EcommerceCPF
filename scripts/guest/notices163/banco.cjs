'use strict';
// Adaptador de memoria. No imprime ni persiste destinos, enlaces o mensajes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {laboratorio}=require('../arm1510/solicitado.cjs');
const {issueGuestAccess}=require('../../../src/lib/guestAccess.ts');
const {dispatchNotice}=require('../../../src/lib/guestNotices.ts');
const paths=new Map();
async function instalar(pool){
  await laboratorio(pool);
  assert.equal(process.env.GUEST_NOTICES_V163,'1');
  await pool.query(fs.readFileSync(path.join(__dirname,'avisos.sql'),'utf8'));
  paths.clear();
}

async function probar(pool,order,channel,stages){
  await laboratorio(pool);
  const read=async()=> (await pool.execute(`SELECT id,tipo,entrega,canal,procesadas,lineas,intentos,estado,acceso
    FROM arm_avisos WHERE pedido_id=? ORDER BY id`,[order]))[0];
  const channels=channel==='web'?['email']:['email','whatsapp'];
  const expected=stages.flatMap(s=>channels.map(c=>[s,c,s==='partial'?12:s==='complete'?20:0,20]));
  const rows=await read();
  assert.deepEqual(rows.map(r=>[r.tipo,r.canal,r.procesadas,r.lineas]),expected);
  assert.equal(new Set(rows.map(r=>r.entrega)).size,expected.length);
  for(const row of rows.filter(r=>r.estado==='pending')){
    const firstEmail=row.canal==='email'&&stages.length===2;
    let fail=firstEmail;
    const calls=[];
    const adapter={
      allowed:async target=>target.order===order&&(target.channel==='email'?
        target.address.endsWith('@example.invalid'):channel==='whatsapp'&&target.address==='1100000053'),
      issueAccess:issueGuestAccess,
      send:async msg=>{
        calls.push(msg);
        if(fail){fail=false;return 'not_accepted'}
        if(msg.accessPath)paths.set(order,msg.accessPath);
        return 'accepted';
      }
    };
    const run=()=>dispatchNotice(pool,row.id,adapter);
    if(firstEmail){
      assert.equal(await run(),false);
      assert.equal(await run(),false);
      assert.equal(calls.length,1,'Esperar el turno de reintento');
      await pool.execute("UPDATE arm_avisos SET proximo=CURRENT_TIMESTAMP(3) WHERE id=? AND motivo='retry'",[row.id]);
    }
    const results=await Promise.all([run(),run()]);
    assert.deepEqual(results.sort(),[false,true]);
    assert.equal(await run(),false);
    assert.equal(calls.length,firstEmail?2:1);
    const msg=calls.at(-1);
    assert.equal(msg.channel,row.canal);
    assert.equal(msg.kind,row.tipo);
    assert.equal(msg.deliveryId,row.entrega);
    assert.equal(Boolean(msg.accessPath),firstEmail);
    if(firstEmail){
      assert.ok(calls[0].accessPath===msg.accessPath,'El enlace debe ser estable');
      assert.ok(msg.accessPath.startsWith('/invitado/activar#alta='));
    }
    if(msg.kind==='partial')assert.match(msg.text,/12 de 20.*8 pendientes/);
    if(msg.kind==='retained')assert.match(msg.subject,/en revisión/);
    if(msg.kind==='complete')assert.equal(msg.subject.includes('Cuenta habilitada'),stages.length===2);
  }
  const sent=await read();
  assert(sent.every(r=>r.estado==='sent'));
  assert.equal(sent.filter(r=>r.acceso===1).length,stages.length>=2?1:0);
  assert(sent.every(r=>r.intentos===(r.acceso===1?2:1)));
  console.log('PASS · Avisos 1.6.3 · '+channel+' · '+stages.join(' → ')+' · '+sent.length+
    ' entregas simuladas únicas. '+(stages.length===2?'Activación solo por correo y reintento estable.':'Sin duplicados.'));
}
module.exports={instalar,probar,accessPath:order=>paths.get(order)};
