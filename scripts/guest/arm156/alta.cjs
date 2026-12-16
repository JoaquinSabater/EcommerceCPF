'use strict';
// 1.5.7 · Integración de laboratorio. La fuente de altas aporta la última revisión
// y el responsable aporta su dictamen. Este adaptador no crea cuentas en el ERP.
const assert=require('node:assert/strict');
const positivo=n=>Number.isSafeInteger(n)&&n>0;
const opaco=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
function campos(obj,keys){
  assert(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&
    keys.every(k=>Object.hasOwn(obj,k)),'Formato de alta inesperado');
}
async function registrarAlta(cx,ficha,dictamen){
  const [[db]]=await cx.query('SELECT DATABASE() db, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert(/^(cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(db.db)&&Number(db.offline)===1&&
    ['OFF','DISABLED'].includes(db.eventos),'Sólo en laboratorio sin red');
  campos(ficha,['prospecto_id','revision','estado']);
  campos(dictamen,['prospecto_id','revision','comercio','titular','cliente_id','referencia','vence','administracion','ventas','identidad']);
  const {prospecto_id:id,revision}=ficha;
  const {comercio,titular,cliente_id:cliente,referencia,vence}=dictamen;
  assert(positivo(id)&&positivo(revision)&&ficha.estado==='presentada'&&dictamen.prospecto_id===id&&
    dictamen.revision===revision,'Falta la presentación vigente');
  assert(positivo(cliente)&&cliente!==2223&&[comercio,titular,referencia].every(opaco)&&positivo(vence)&&
    vence>Date.now()&&dictamen.administracion===1&&dictamen.ventas===1&&dictamen.identidad===1,'Falta validar el alta');
  await cx.beginTransaction();
  try{
    const raw=process.env.GUEST_ARM_SELLER_ID_V157;
    const technical=process.env.GUEST_ARM_TECHNICAL_V157??'0';
    const empty=process.env.GUEST_ARM_WITHOUT_SELLER_V156??'0';
    assert(process.env.GUEST_ARM_V156==='1','Modo ARM desactivado');
    let vendedor=null;
    if(technical==='1'&&empty==='0'){
      assert(positivo(Number(raw))&&String(Number(raw))===raw,'Identificador técnico inválido');
      vendedor=Number(raw);
      const [permit]=await cx.execute('SELECT t.vendedor_id FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id WHERE t.id=1 AND t.activo=1 AND CAST(CONVERT(v.nombre USING utf8mb4) AS BINARY)=CAST(CONVERT(\'ARM – Captación Digital\' USING utf8mb4) AS BINARY) AND t.vendedor_id=? AND NOT EXISTS (SELECT 1 FROM vendedores otro WHERE otro.nombre=v.nombre AND otro.id<>v.id FOR SHARE) FOR SHARE',[vendedor]);
      assert(permit.length===1,'Falta habilitación del vendedor técnico');
    }else assert(technical==='0'&&empty==='1'&&raw===undefined,'Modo de alta ambiguo');
    const [o]=await cx.execute('SELECT solicitada,comercio,titular,cliente_id,pedido_id FROM arm_oportunidades WHERE prospecto_id=? FOR UPDATE',[id]);
    assert(o.length===1&&o[0].solicitada===1&&o[0].comercio===comercio&&o[0].titular===titular&&
      o[0].pedido_id===null&&(o[0].cliente_id===null||Number(o[0].cliente_id)===cliente),'Oportunidad incompatible');
    const [c]=await cx.execute('SELECT id,prospecto_id,habilitado,vendedor_id FROM clientes WHERE id=? OR prospecto_id=? FOR SHARE',[cliente,id]);
    assert(c.length===1&&Number(c[0].id)===cliente&&Number(c[0].prospecto_id)===id&&c[0].habilitado===1&&
      c[0].vendedor_id===vendedor,'Revisar la cuenta del prospecto');
    const [prev]=await cx.execute('SELECT * FROM arm_altas_verificadas WHERE prospecto_id=? FOR UPDATE',[id]);
    if(prev.length){
      const a=prev[0];
      assert(a.vendedor_tecnico_id===vendedor&&a.comercio===comercio&&a.titular===titular&&Number(a.cliente_id)===cliente&&a.referencia===referencia&&
        Number(a.vence)===vence&&Number(a.revision)===revision&&a.administracion===1&&a.ventas===1&&a.identidad===1,
        'Revisión distinta o revocada. Requiere conciliación');
    }else{
      assert(o[0].cliente_id===null,'Vínculo anterior sin evidencia');
      await cx.execute('INSERT INTO arm_altas_verificadas (prospecto_id,comercio,titular,cliente_id,referencia,vence,administracion,ventas,identidad,revision,vendedor_tecnico_id) VALUES (?,?,?,?,?,?,1,1,1,?,?)',
        [id,comercio,titular,cliente,referencia,vence,revision,vendedor]);
    }
    await cx.commit();
    return prev.length?'repetida':'registrada';
  }catch(e){await cx.rollback();throw e}
}
module.exports={registrarAlta};
