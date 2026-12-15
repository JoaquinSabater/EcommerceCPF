'use strict';
// Sólo en la base descartable antes de instalar la barrera. Representa un
// acuse anterior con su CRM ya conciliado pero sin la nueva ficha de 14 datos.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const ref=()=>randomBytes(16).toString('hex');
const visitor={attempt:ref(),subject:ref()};
const proof=ref()+ref();
const profile={business:'Prueba histórica',cuit:'30000006994',contact:'Persona de prueba',
  phone:'1100000699',email:'prueba699@example.invalid',address:'Calle de muestra 1',
  city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000'};
async function sembrar(cx){
  const [[s]]=await cx.query('SELECT DATABASE() db,@@global.skip_networking offline,@@global.event_scheduler eventos');
  assert(/^prueba_[0-9a-f]{16}$/.test(s.db)&&Number(s.offline)===1&&['OFF','DISABLED'].includes(s.eventos));
  const alta=ref(),serie=ref(),ficha=JSON.stringify(profile);
  const insertar=async(sql,args)=>(await cx.execute(sql,args))[0].insertId;
  await cx.beginTransaction();
  try{
    const crm=await insertar('INSERT INTO prospectos(cuit,telefono,email,provincia_id,vendedor_id,convertido) VALUES(?,?,?,NULL,901,1)',
      [profile.cuit,profile.phone,profile.email]);
    const cliente=await insertar(`INSERT INTO clientes(razon_social,cuit_dni,telefono,email,prospecto_id,vendedor_id,habilitado)
      VALUES(?,?,?,?,?,901,0)`,[profile.business,profile.cuit,profile.phone,profile.email,crm]);
    const id=await insertar(`INSERT INTO pedido_preliminar(cliente_id,vendedor_id,estado_preliminar,categoria_principal_id)
      VALUES(?,901,'pendiente',1)`,[cliente]);
    await insertar(`INSERT INTO pedido_preliminar_detalle(pedido_preliminar_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario)
      VALUES(?,'TEST0003',100,2)`,[id]);
    const arm=await insertar('INSERT INTO arm_ingresos_web(serie) VALUES(?)',[serie]);
    await insertar(`INSERT INTO arm_oportunidades(prospecto_id,comercio,serie,titular,captador,canal,origen,origen_ref,solicitada,cliente_id,alta_ref,pedido_id)
      VALUES(?,?,?,?,'ARM_CAPTACION_DIGITAL','web','web',?,1,?,?,?)`,[arm,ref(),serie,visitor.subject,visitor.attempt,cliente,alta,id]);
    await insertar('INSERT INTO arm_mapa_crm(prospecto_id,crm_id) VALUES(?,?)',[arm,crm]);
    await insertar(`INSERT INTO arm_cierres (pedido_id,cliente_id,prospecto_id,vendedor_tecnico_id,por_detalle,captador,canal,origen,origen_ref,alta_ref)
      VALUES(?,?,?,901,1,'ARM_CAPTACION_DIGITAL','web','web',?,?)`,[id,cliente,arm,visitor.attempt,alta]);
    await insertar(`INSERT INTO arm_solicitudes(pedido_id,cliente_id,prospecto_id,crm_id,vendedor_id,revision,huella,
      ficha_original,ficha,intento,titular,canal,total_centavos) VALUES(?,?,?,?,901,4,?,?,?,?,?,'web',20000)`,
      [id,cliente,arm,crm,proof,ficha,ficha,visitor.attempt,visitor.subject]);
    await insertar('INSERT INTO carrito_invitado_acuses(cart_id,cliente_id,huella,pedido_id) VALUES(UNHEX(?),?,UNHEX(?),?)',
      [visitor.attempt,cliente,proof,id]);
    await cx.commit();
  }catch(e){await cx.rollback();throw e}
}
module.exports={sembrar,visitor,proof,profile};
