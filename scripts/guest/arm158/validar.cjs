'use strict';
// 1.5.10 · Sólo por una conexión dedicada del responsable a una copia de ensayo.
// La revisión, la huella y la referencia se conservan fuera del navegador del comprador.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {local}=require('../erp/instalar.cjs');
const roles=['administracion','ventas'];
const decisiones=['aprobar','observar','rechazar','revocar'];
const campos=['pedido_id','revision','huella','usuario_id','rol','decision','referencia','vence'];
const entero=value=>Number.isSafeInteger(value)&&value>0;

async function entorno(cx){
  const [[s]]=await cx.query('SELECT DATABASE() db,@@global.skip_networking offline,@@global.event_scheduler eventos,VERSION() motor');
  assert(/^(cpf_carrito_ensayo|(?:prueba|tienda)_[0-9a-f]{16})$/.test(s.db)&&
    Number(s.offline)===1&&['OFF','DISABLED'].includes(s.eventos)&&/^8\./.test(s.motor),'Sólo réplica aislada');
}
// 1.6.7 · El indicador de informes pertenece al ERP. La identidad depende de la
// reserva activa, la grafía exacta y la ausencia de otro vendedor homónimo.
async function verificarTecnico(cx){
  const [[reserved]]=await cx.query(`SELECT COUNT(*) n FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id
    WHERE t.id=1 AND t.activo=1 AND t.vendedor_id>0
      AND CAST(CONVERT(v.nombre USING utf8mb4) AS BINARY)=CAST(CONVERT('ARM – Captación Digital' USING utf8mb4) AS BINARY)
      AND NOT EXISTS (SELECT 1 FROM vendedores otro WHERE otro.nombre=v.nombre AND otro.id<>v.id)`);
  assert.equal(Number(reserved.n),1,'Revisar reserva activa, identidad exacta y unicidad del vendedor técnico');
}
async function instalarBloqueo(cx,sembrarAnterior){
  await entorno(cx);
  const [[count]]=await cx.query('SELECT COUNT(*) n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert.equal(Number(count.n),0,'Se requiere una copia nueva, sin disparadores previos');
  const [[table]]=await cx.query(`SELECT COUNT(*) n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB' AND TABLE_NAME IN
    ('arm_solicitudes','clientes','pedido_preliminar','pedido_preliminar_detalle','pedidos',
     'carrito_invitado_tecnico','carrito_invitado_publicacion','vendedores','articulos','items','item_detalle','subcategorias')`);
  assert.equal(Number(table.n),12,'Faltan tablas de ensayo InnoDB');
  await cx.query('SELECT pedido_preliminar_id,pedido_id FROM pedido_preliminar_detalle LIMIT 0');
  await verificarTecnico(cx);
  const [[prev]]=await cx.query('SELECT COUNT(*) n FROM arm_solicitudes');
  assert.equal(Number(prev.n),0,'Instalar la barrera antes de aceptar solicitudes');
  if(sembrarAnterior){
    const [[base]]=await cx.query('SELECT DATABASE() db');
    assert.match(base.db,/^prueba_[a-f0-9]{16}$/);
    assert.equal(sembrarAnterior,require('../arm1510/legado.cjs').sembrar);
    await sembrarAnterior(cx);
  }
  const ddl=fs.readFileSync(path.join(__dirname,'bloqueo.sql'),'utf8');
  const parts=ddl.replace(/^\s*(?:--[^\n]*|DELIMITER [^\n]*)$/gm,'').split('$$').map(s=>s.trim()).filter(Boolean);
  for(const sql of parts){
    assert(/^CREATE (?:TRIGGER|PROCEDURE|TABLE|SQL SECURITY INVOKER VIEW) arm(?:158)?_/.test(sql));
    if(sql.startsWith('CREATE TRIGGER ')){
      assert(/^CREATE TRIGGER arm158_[a-z_]+ BEFORE (?:INSERT|UPDATE|DELETE) ON (?:arm_validaciones|arm_solicitudes|pedido_preliminar|pedido_preliminar_detalle|clientes) FOR EACH ROW\b/.test(sql),
        'Disparador fuera del alcance de la prueba de alta y preliminar');
    }
  }
  const expected=parts.filter(x=>x.startsWith('CREATE TRIGGER ')).map(x=>x.split(' ')[2]).sort();
  const required=['validacion','ficha','preliminar','detalle'].flatMap(type=>['i','u','d'].map(op=>'arm158_'+type+'_'+op));
  assert.deepEqual(expected,[...required,'arm158_cliente_u','arm158_cliente_d'].sort());
  for(const sql of parts)await cx.query(sql);
  const [triggers]=await cx.query('SELECT TRIGGER_NAME nombre FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
  assert.deepEqual(triggers.map(x=>x.nombre).sort(),expected);
  // Exponer sólo el resultado de la comprobación. La tienda no necesita privilegios DDL.
  const names=expected.map(n=>"'"+n+"'").join(',');
  await cx.query('CREATE SQL SECURITY DEFINER VIEW arm_barrera AS SELECT COUNT(*)='+expected.length+
    ' AS completa,1510 AS version FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME IN ('+names+')');
  const [[guard]]=await cx.query('SELECT completa,version FROM arm_barrera');
  assert.equal(guard.version,1510,'Versión de barrera incompatible');
  assert.equal(guard.completa,1,'Control de instalación incompleto');
}
function formato(d){
  assert(d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).length===campos.length&&
    campos.every(k=>Object.hasOwn(d,k)),'Formato de dictamen');
  assert(entero(d.pedido_id)&&entero(d.revision)&&entero(d.usuario_id)&&roles.includes(d.rol)&&
    decisiones.includes(d.decision)&&typeof d.referencia==='string'&&/^[a-f0-9]{32}$/.test(d.referencia)&&
    typeof d.huella==='string'&&/^[a-f0-9]{64}$/.test(d.huella),'Referencia o decisión inválida');
  assert(d.decision==='aprobar'?entero(d.vence):d.vence===null,'Vigencia inválida');
}
async function autorizado(cx,d){
  assert(d&&entero(d.usuario_id)&&roles.includes(d.rol),'Usuario o rol inválido');
  const [actor]=await cx.execute(`SELECT usuario_id FROM arm_validadores WHERE usuario_id=? AND rol=? AND activo=1
    AND (DATABASE()<>'cpf_carrito_ensayo' OR BINARY SUBSTRING_INDEX(SESSION_USER(),'@',1)=BINARY CONCAT('arm158_u_',usuario_id)) FOR SHARE`,
    [d.usuario_id,d.rol]);
  assert.equal(actor.length,1,'Usuario o rol sin autorización');
}
async function validar(cx,d){
  formato(d);
  await entorno(cx);
  await cx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
  await cx.beginTransaction();
  try{
    const [rows]=await cx.execute(`SELECT cliente_id FROM arm_revision
      WHERE pedido_id=? AND revision=? AND huella=? FOR UPDATE`,[d.pedido_id,d.revision,d.huella]);
    assert.equal(rows.length,1,'La solicitud cambió o no existe');
    await autorizado(cx,d);
    const [exists]=await cx.execute('SELECT * FROM arm_validaciones WHERE referencia=? FOR UPDATE',[d.referencia]);
    const estado=async()=>{
      const [[s]]=await cx.execute('SELECT estado FROM arm_pendientes WHERE pedido_id=?',[d.pedido_id]);
      return s.estado;
    };
    if(exists.length){
      assert(campos.every(k=>exists[0][k]===d[k]),'Referencia ya usada para otra decisión');
    }else{
      const prior=await estado();
      assert(['pendiente','aprobado'].includes(prior),'La revisión fue retenida');
      if(d.decision==='revocar'){
        const [approval]=await cx.execute("SELECT 1 FROM arm_validaciones WHERE pedido_id=? AND revision=? AND rol=? AND decision='aprobar' FOR SHARE",
          [d.pedido_id,d.revision,d.rol]);
        assert.equal(approval.length,1,'Falta la aprobación que se quiere revocar');
      }
      await cx.execute('INSERT INTO arm_validaciones ('+campos.join(',')+') VALUES (?,?,?,?,?,?,?,?)',campos.map(k=>d[k]));
      if(d.decision!=='aprobar')await cx.execute('UPDATE clientes SET habilitado=0 WHERE id=? AND habilitado=1',[rows[0].cliente_id]);
    }
    const result={estado:await estado(),repetida:exists.length===1};
    if(result.estado==='aprobado'&&!result.repetida){
      // La tienda nunca llama este módulo. Sólo el banco descartable incluye
      // un simulador del efecto de la segunda firma, en la misma transacción.
      const [[base]]=await cx.query('SELECT DATABASE() db');
      if(/^(prueba|tienda)_[a-f0-9]{16}$/.test(base.db)){
        result.emision=await require('../arm1510/solicitado.cjs').automatico(cx,d.pedido_id,rows[0].cliente_id);
        if(process.env.GUEST_NOTICES_V163==='1')
          await require('../../../src/lib/guestNotices.ts').enqueueNotice(cx,d.pedido_id,'approval');
      }
    }
    await cx.commit();
    return result;
  }catch(e){await cx.rollback();throw e}
}
async function consulta(cx,d,fn){
  await entorno(cx);
  await cx.beginTransaction();
  try{
    await autorizado(cx,d);
    const result=await fn();
    await cx.commit();return result;
  }catch(e){await cx.rollback();throw e}
}
// Adaptador de ensayo. El formulario de compra nunca autoriza correcciones.
async function corregir(cx,d,cambios){
  assert(entero(d.pedido_id)&&entero(d.revision)&&typeof d.huella==='string'&&/^[a-f0-9]{64}$/.test(d.huella));
  return consulta(cx,d,async()=>{
    await require('../arm1510/solicitado.cjs').laboratorio(cx);
    const [rows]=await cx.execute('SELECT * FROM arm_revision WHERE pedido_id=? AND revision=? AND huella=? FOR UPDATE',
      [d.pedido_id,d.revision,d.huella]);
    assert.equal(rows.length,1,'Revisar nuevamente la ficha');
    const {ficha,cliente_id,vendedor_id,crm_id,prospecto_id}=rows[0];
    // No cambiar la identidad, el domicilio ni la compra aceptada.
    const editables=['nombre','apellido','condicion_iva_id','contact'];
    if(Object.keys(ficha).length===9)editables.push('localidad_id','provincia_id');
    assert(cambios&&Object.getPrototypeOf(cambios)===Object.prototype&&Object.keys(cambios).length>0);
    for(const [k,v] of Object.entries(cambios)){
      assert(editables.includes(k),'Campo no editable');
      if(k.endsWith('_id')){assert(entero(v));ficha[k]=v}
      else{
        assert(typeof v==='string'&&!/[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(v));
        const valor=v.normalize('NFC').trim();
        assert(valor&&Array.from(valor).length<=(k==='contact'?80:100));
        ficha[k]=valor;
      }
    }
    const cuerpo=JSON.stringify(ficha);
    await cx.execute('UPDATE arm_solicitudes SET ficha=? WHERE pedido_id=?',[cuerpo,d.pedido_id]);
    // Si faltaba la provincia en un prospecto anterior sólo se completa
    // el valor vacío. El control posterior comprueba la relación exacta.
    await cx.execute('UPDATE prospectos SET provincia_id=? WHERE id=? AND provincia_id IS NULL AND vendedor_id=? AND convertido=1',
      [ficha.provincia_id,crm_id,vendedor_id]);
    await cx.execute('UPDATE clientes SET nombre=?,apellido=?,contacto=?,domicilio=?,localidad_id=?,condicion_iva_id=? WHERE id=? AND habilitado=0',
      [ficha.nombre,ficha.apellido,ficha.contact,ficha.address,ficha.localidad_id,ficha.condicion_iva_id,cliente_id]);
    await cx.execute('CALL arm158_comprobar(?,?,?,?,?)',[cuerpo,cliente_id,vendedor_id,crm_id,prospecto_id]);
    const [[actual]]=await cx.execute('SELECT pedido_id,revision,huella FROM arm_revision WHERE pedido_id=?',[d.pedido_id]);
    return actual;
  });
}
async function listar(cx,d){
  return consulta(cx,d,async()=>(await cx.query('SELECT pedido_id,revision,huella,estado FROM arm_pendientes ORDER BY pedido_id'))[0]);
}
async function ver(cx,d){
  assert(d&&entero(d.pedido_id)&&entero(d.revision)&&typeof d.huella==='string'&&/^[a-f0-9]{64}$/.test(d.huella));
  return consulta(cx,d,async()=>{
    const [headers]=await cx.execute(`SELECT p.pedido_id,p.revision,p.huella,p.estado,s.ficha,s.canal,s.total_centavos
      FROM arm_pendientes p JOIN arm_solicitudes s ON s.pedido_id=p.pedido_id
      WHERE p.pedido_id=? AND p.revision=? AND p.huella=?`,[d.pedido_id,d.revision,d.huella]);
    assert.equal(headers.length,1,'Solicitud no encontrada');
    const [lineas]=await cx.execute(`SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad,precio_unitario
      FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=? ORDER BY id`,[d.pedido_id]);
    return {...headers[0],lineas};
  });
}
async function main(){
  const action=process.argv[2];
  assert(process.argv.length===3&&['--listar','--validar','--ver'].includes(action));
  assert(!process.stdin.isTTY);
  // Nunca incluir la ficha en trazas de comandos ni permitir redirigirla a un archivo.
  if(action==='--ver')assert(process.stdout.isTTY);
  let data='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){data+=chunk;assert(data.length<=2048)}
  const input=JSON.parse(data);
  const command={'--listar':listar,'--validar':validar,'--ver':ver}[action];
  const cx=await local();
  try{process.stdout.write(JSON.stringify(await command(cx,input),null,2)+'\n')}
  finally{await cx.end()}
}
module.exports={verificarTecnico,instalarBloqueo,validar,listar,ver,corregir};
if(require.main===module)main().catch(()=>{console.error('No se pudo confirmar el resultado del ensayo. Revisar la solicitud y el rol.');process.exitCode=1});
