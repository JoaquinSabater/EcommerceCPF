'use strict';
// 1.5.7 · Importación interna de una decisión previa de alta y primera compra.
// No exponer este módulo al navegador ni usarlo para autorizar desde el chatbot.
const assert=require('node:assert/strict');
const positive=n=>Number.isSafeInteger(n)&&n>0;
const fields=['cliente_id','serie','titular','revision','referencia','auth_id','alta_verificada',
  'condiciones_verificadas','primera_verificada','comprobada','vence','vendedor_id'];
const reference=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);

function vendedor(d){
  const env=process.env, tecnico=env.GUEST_ARM_TECHNICAL_V157??'0';
  const sin=env.GUEST_ARM_WITHOUT_SELLER_V156??'0';
  assert(env.GUEST_ARM_V156==='1');
  if(tecnico==='0'&&sin==='1'){
    assert(env.GUEST_ARM_SELLER_ID_V157===undefined&&(!Object.hasOwn(d,'vendedor_id')||d.vendedor_id===null));
    return null;
  }
  assert(tecnico==='1'&&sin==='0'&&Object.hasOwn(d,'vendedor_id')&&positive(d.vendedor_id)&&
    String(d.vendedor_id)===env.GUEST_ARM_SELLER_ID_V157);
  return d.vendedor_id;
}

async function registrarPrimera(cx,d){
  const [[server]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert(Number(server.offline)===1 && /^(cpf_carrito_ensayo|(?:prueba|tienda)_[0-9a-f]{16})$/.test(server.db)
    && ['OFF','DISABLED'].includes(server.eventos));
  assert(d && positive(d.cliente_id) && positive(d.revision));
  await cx.beginTransaction();
  try{
    const id=d.cliente_id;
    await cx.execute("INSERT INTO carrito_invitado_revision (cliente_id,revision,estado) VALUES (?,0,'retenida') ON DUPLICATE KEY UPDATE cliente_id=cliente_id",[id]);
    const [[current]]=await cx.execute('SELECT revision FROM carrito_invitado_revision WHERE cliente_id=? FOR UPDATE',[id]);
    if(d.revision<=Number(current.revision)) throw Error('Revisión no posterior');
    const revoke=d.revocar===true && Object.keys(d).length===3;
    await cx.execute('UPDATE carrito_invitado_revision SET revision=?,estado=? WHERE cliente_id=?',
      [d.revision,revoke?'revocada':'retenida',id]);
    if(revoke){await cx.commit();return 'revocada'}
    const [previous]=await cx.execute('SELECT comprobada FROM carrito_invitado_arm_dictamen WHERE cliente_id=? FOR UPDATE',[id]);
    try{
      const now=Date.now();
      const vendedor_id=vendedor(d);
      d={...d,vendedor_id};
      assert(Object.keys(d).length===fields.length&&fields.every(f=>Object.hasOwn(d,f)));
      assert(reference(d.serie)&&reference(d.titular)&&positive(d.auth_id));
      assert(typeof d.referencia==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(d.referencia));
      assert(d.alta_verificada===1&&d.condiciones_verificadas===1&&d.primera_verificada===1);
      assert(positive(d.comprobada)&&d.comprobada<=now&&positive(d.vence)&&d.vence>now&&d.vence-d.comprobada<=7200000);
      if(vendedor_id!==null){
        const [rows]=await cx.execute('SELECT t.id FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id '+
          'WHERE t.id=1 AND t.activo=1 AND CAST(CONVERT(v.nombre USING utf8mb4) AS BINARY)=CAST(CONVERT(\'ARM – Captación Digital\' USING utf8mb4) AS BINARY) AND t.vendedor_id=? AND NOT EXISTS (SELECT 1 FROM vendedores otro WHERE otro.nombre=v.nombre AND otro.id<>v.id FOR SHARE) FOR SHARE',[vendedor_id]);
        assert.equal(rows.length,1);
      }
      if(previous.length){
        assert(d.comprobada>=Number(previous[0].comprobada));
        await cx.execute('UPDATE carrito_invitado_arm_dictamen SET '+fields.slice(1).map(f=>f+'=?').join(',')+
          ' WHERE cliente_id=?',[...fields.slice(1).map(f=>d[f]),id]);
      }else{
        await cx.execute('INSERT INTO carrito_invitado_arm_dictamen ('+fields.join(',')+') VALUES ('+
          fields.map(()=>'?').join(',')+')',fields.map(f=>d[f]));
      }
    }catch(e){
      if(!['ERR_ASSERTION','ER_DUP_ENTRY'].includes(e.code))throw e;
      await cx.commit();
      return 'retenida';
    }
    await cx.execute("UPDATE carrito_invitado_revision SET estado='recibida' WHERE cliente_id=?",[id]);
    const [ready]=await cx.execute('SELECT cliente_id FROM carrito_invitado_arm_habilitacion WHERE cliente_id=?',[id]);
    if(ready.length!==1) await cx.execute("UPDATE carrito_invitado_revision SET estado='retenida' WHERE cliente_id=?",[id]);
    await cx.commit();
    return ready.length===1?'verificada':'retenida';
  }catch(e){
    await cx.rollback();
    throw e;
  }
}
module.exports={registrarPrimera};
