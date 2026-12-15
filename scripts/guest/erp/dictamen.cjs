'use strict';
// Únicamente registros ya resueltos por ERP/Administración. La tienda no otorga condiciones.
const assert=require('node:assert/strict');
const {local}=require('./instalar.cjs');
const positivo=n=>Number.isSafeInteger(n)&&n>0;
const campos=['cliente_id','revision','referencia','auth_id','vendedor_id','alta_verificada',
  'condiciones_verificadas','recompra_verificada','pago_conciliado','remito_id','comprobada','vence'];

async function registrar(cx,d) {
  const [[srv]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline');
  assert(Number(srv.offline)===1 && /^(cpf_carrito_ensayo|(?:prueba|tienda)_[0-9a-f]{16})$/.test(srv.db));
  assert(d && positivo(d.cliente_id) && positivo(d.revision));
  await cx.beginTransaction();
  try{
    await cx.execute("INSERT INTO carrito_invitado_revision (cliente_id,revision,estado) VALUES (?,0,'retenida') ON DUPLICATE KEY UPDATE cliente_id=cliente_id",[d.cliente_id]);
    const [[ultima]]=await cx.execute('SELECT revision FROM carrito_invitado_revision WHERE cliente_id=? FOR UPDATE',[d.cliente_id]);
    if(d.revision<=Number(ultima.revision)) throw Error('Revisión no posterior');
    const revocar=d.revocar===true && Object.keys(d).length===3;
    await cx.execute('UPDATE carrito_invitado_revision SET revision=?,estado=? WHERE cliente_id=?',
      [d.revision,revocar?'revocada':'retenida',d.cliente_id]);
    if(revocar){
      await cx.commit();
      return 'revocada';
    }
    const [prev]=await cx.execute('SELECT comprobada FROM carrito_invitado_dictamen WHERE cliente_id=? FOR UPDATE',[d.cliente_id]);
    try {
      const ahora=Date.now();
      assert(Object.keys(d).length===campos.length && campos.every(c=>Object.hasOwn(d,c)));
      assert(positivo(d.auth_id)&&positivo(d.vendedor_id)&&typeof d.referencia==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(d.referencia));
      assert(positivo(d.comprobada)&&d.comprobada<=ahora && positivo(d.vence) && d.vence>ahora && d.vence-d.comprobada<=7200000);
      if(prev.length) assert(d.comprobada>=Number(prev[0].comprobada));
      assert([d.alta_verificada,d.condiciones_verificadas,d.pago_conciliado].every(n=>[0,1].includes(n)));
      assert([0,1,null].includes(d.recompra_verificada)&&(d.remito_id===null||positivo(d.remito_id)));
      if(prev.length){
        await cx.execute('UPDATE carrito_invitado_dictamen SET '+campos.slice(1).map(c=>c+'=?').join(',')+
          ' WHERE cliente_id=?',[...campos.slice(1).map(c=>d[c]),d.cliente_id]);
      }else{
        await cx.execute('INSERT INTO carrito_invitado_dictamen ('+campos.join(',')+') VALUES ('+
          campos.map(()=>'?').join(',')+')',campos.map(c=>d[c]));
      }
    }catch(e){
      // Un dictamen más nuevo inconsistente desplaza al anterior, nunca lo reactiva.
      if(e.code!=='ERR_ASSERTION' && e.code!=='ER_DUP_ENTRY')throw e;
      await cx.commit();
      return 'retenida';
    }
    await cx.execute("UPDATE carrito_invitado_revision SET estado='recibida' WHERE cliente_id=?",[d.cliente_id]);
    const [vigentes]=await cx.execute('SELECT cliente_id FROM carrito_invitado_habilitacion WHERE cliente_id=? AND alta_verificada=1 AND condiciones_verificadas=1 AND recompra_verificada IS NOT NULL',[d.cliente_id]);
    if(vigentes.length!==1) await cx.execute("UPDATE carrito_invitado_revision SET estado='retenida' WHERE cliente_id=?",[d.cliente_id]);
    await cx.commit();
    return vigentes.length===1?'verificada':'retenida';
  } catch(e) {
    await cx.rollback();
    throw e;
  }
}
async function main(){
  if(process.stdin.isTTY||process.argv.length!==2)throw Error();
  let entrada='';
  process.stdin.setEncoding('utf8');
  for await(const parte of process.stdin){entrada+=parte;if(entrada.length>2048)throw Error();}
  const d=JSON.parse(entrada);
  const cx=await local();
  try {
    const estado=await registrar(cx,d);
    console.log(estado);
    if(estado==='retenida')process.exitCode=2;
  } finally {await cx.end();}
}
module.exports={registrar};
if(require.main===module)main().catch(()=>{
  console.error('Sin actualización confirmada. Detener el ensayo y revisar la decisión o su revocación.');
  process.exitCode=1;
});
