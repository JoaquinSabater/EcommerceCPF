'use strict';
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {verificarAlta}=require('./verificar-ficha.cjs');
const {verificarTecnico}=require('./validar.cjs');
const ref=()=>randomBytes(16).toString('hex');
module.exports=async(pool,load)=>{
  await require('./pruebas-bloqueo.cjs')(pool,load);
  const {pendingCheckout}=load('@/lib/guestPending'),{transaction}=load('@/lib/waDraft');
  const key=ref();
  const profile={business:'Ensayo de concurrencia',cuit:'30000003308',contact:'Mayorista de prueba',phone:'1100000330',
    email:'prueba330@example.invalid',address:'Calle de prueba 123',city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000',
    nombre:'Nombre de ensayo',apellido:'Apellido de ensayo',provincia_id:101,localidad_id:501,condicion_iva_id:71};
  const cart={subject:ref(),attempt:ref(),items:[{sku:'TEST0003',cantidad:100}]};
  const run=(body,v=cart)=>transaction(pool,cx=>pendingCheckout(cx,key,v,body));
  const review={action:'guestReview',profile};
  const conteos=async()=>{
    const tablas=['prospectos','arm_ingresos_web','arm_oportunidades','arm_mapa_crm','clientes','pedido_preliminar',
      'pedido_preliminar_detalle','arm_cierres','arm_solicitudes','carrito_invitado_acuses','arm_identidades','arm_intentos'];
    const [[row]]=await pool.query('SELECT '+tablas.map(t=>'(SELECT COUNT(*) FROM '+t+') AS '+t).join(','));
    return row;
  };
  const inicial=await conteos();
  // Cambios únicamente en la muestra descartable y revertidos en cada caso.
  for(const cambio of [
    "UPDATE vendedores SET nombre='ARM – Captacion Digital' WHERE id=901",
    "INSERT INTO vendedores(id,nombre) VALUES(902,'ARM – Captación Digital')",
    'UPDATE carrito_invitado_tecnico SET activo=0 WHERE id=1'
  ]){
    await assert.rejects(transaction(pool,async cx=>{
      await cx.execute(cambio);
      await assert.rejects(verificarTecnico(cx),{code:'ERR_ASSERTION'});
      return pendingCheckout(cx,key,cart,review);
    }),{code:'ACCOUNT'});
  }
  assert.deepEqual(await conteos(),inicial);
  console.log('PASS · Reserva inactiva, nombre sin acento y vendedor duplicado bloquean la verificación y el alta.');
  for(const cambio of [
    {nombre:' '},{apellido:''},{provincia_id:'101'},{localidad_id:501.1},{condicion_iva_id:0},{localidad_id:503},
    {condicion_iva_id:9876},{city:'Ciudad de muestra'},{province:'BUENOS AIRES'},{vendedor_id:1},{habilitado:1}
  ])await assert.rejects(run({...review,profile:{...profile,...cambio}}),{code:'INVALID'});
  for(const campo of ['nombre','apellido','localidad_id','provincia_id','condicion_iva_id']){
    const incompleta={...profile};
    delete incompleta[campo];
    await assert.rejects(run({...review,profile:incompleta}),{code:'INVALID'});
  }
  // Distintos formatos y orden de claves deben producir la misma revisión.
  const {proof,expires}=await run({...review,profile:Object.fromEntries(Object.entries({
    ...profile,cuit:'30-00000330-8',email:profile.email.toUpperCase(),apellido:'  '+profile.apellido+'  '
  }).reverse())});
  const confirm={action:'guestConfirm',profile,proof,expires,accepted:true};
  await assert.rejects(run({...confirm,accepted:false}),{code:'INVALID'});
  for(const cambio of [
    {city:'Otro destino'},{nombre:'Otra persona'},{apellido:'Otro apellido'},{contact:'Otro contacto'},
    {condicion_iva_id:72},{localidad_id:502,city:'Ciudad de muestra'},
    {localidad_id:503,provincia_id:102,province:'Provincia de ensayo'}
  ])await assert.rejects(run({...confirm,profile:{...profile,...cambio}}),{code:'CHANGED'});
  await pool.execute("UPDATE localidad SET nombre='Ciudad modificada' WHERE id=501");
  try{await assert.rejects(run(confirm),{code:'CHANGED'})}
  finally{await pool.execute('UPDATE localidad SET nombre=? WHERE id=501',[profile.city])}
  await pool.execute("UPDATE condiciones_iva SET descripcion='Categoría modificada' WHERE id=71");
  try{await assert.rejects(run(confirm),{code:'CHANGED'})}
  finally{await pool.execute("UPDATE condiciones_iva SET descripcion='Régimen de ensayo' WHERE id=71")}
  await assert.rejects(run(confirm,{...cart,items:[{sku:'TEST0003',cantidad:101}]}),{code:'CHANGED'});
  await assert.rejects(run({...confirm,expires:Date.now()-100}),{code:'EXPIRED'});
  await assert.rejects(run(review,{...cart,items:[...cart.items,...cart.items]}),{code:'INVALID'});
  assert.deepEqual(await conteos(),inicial);
  console.log('PASS · Rechazo de campos vacíos y ausentes, IDs no válidos, homónimo de otra provincia, vendedor o estado impuestos y cambios de padrón o de ficha tras la revisión.');
  // Simula una interrupción después de escribir incluso el acuse, antes de confirmar la transacción.
  const corte=new Error('Interrupción de ensayo');
  for(const indicador of [0,1]){
    await assert.rejects(transaction(pool,async cx=>{
      await cx.execute('UPDATE vendedores SET excluir_informes=? WHERE id=901',[indicador]);
      await verificarTecnico(cx);
      const resultado=await pendingCheckout(cx,key,cart,confirm);
      assert(resultado.orderId>0&&!resultado.recovered);
      const [[registro]]=await cx.query('SELECT excluir_informes FROM vendedores WHERE id=901');
      assert.equal(registro.excluir_informes,indicador);
      throw corte;
    }),e=>e===corte);
    assert.deepEqual(await conteos(),inicial);
  }
  assert.equal((await pool.query('SELECT excluir_informes FROM vendedores WHERE id=901'))[0][0].excluir_informes,0);
  console.log('PASS · La misma revisión admite alta con indicador de informes 0 o 1, sin modificarlo. Ambos ensayos se revierten.');
  assert.equal((await run({action:'guestStatus'})).orderId,null);
  const [a,b,...extra]=await Promise.all(Array.from({length:5},()=>run(confirm)));
  assert.equal(a.orderId,b.orderId);
  assert(extra.every(x=>x.orderId===a.orderId));
  assert.equal([a,b,...extra].filter(x=>!x.recovered).length,1);
  assert.equal((await run({action:'guestStatus'})).orderId,a.orderId);
  await assert.rejects(run({action:'guestStatus'},{...cart,subject:ref()}),{code:'CHECK'});
  await verificarAlta(pool,a.orderId,profile,'web',1);
  const final=await conteos();
  for(const t of ['prospectos','arm_oportunidades','clientes','pedido_preliminar','pedido_preliminar_detalle','arm_cierres','arm_solicitudes','carrito_invitado_acuses'])
    assert.equal(final[t]-inicial[t],1,t);
  const duplicate={...cart,subject:ref(),attempt:ref()};
  const other=await run(review,duplicate);
  await assert.rejects(run({...confirm,proof:other.proof,expires:other.expires},duplicate),{code:'ACCOUNT'});
  assert.deepEqual(await conteos(),final);
  console.log('PASS · Ficha de 14 claves normalizada y cinco columnas derivadas, reversión integral antes del cierre, cinco envíos simultáneos con una sola alta y un acuse, duplicado rechazado desde otra sesión.');

  const ficha={...profile,cuit:'30000003316',phone:'1100000331',email:'prueba331@example.invalid'};
  const nuevo={...cart,subject:ref(),attempt:ref()};
  const [crm]=await pool.execute(`INSERT INTO prospectos(cuit,email,telefono,vendedor_id,provincia_id,convertido)
    VALUES('30-00000331-6','otro331@example.invalid','(11) 0000-0331',901,NULL,0)`);
  const antes=await conteos();
  const solicitar=async()=>{
    const {proof,expires}=await run({action:'guestReview',profile:ficha},nuevo);
    return run({action:'guestConfirm',profile:ficha,proof,expires,accepted:true},nuevo);
  };
  await assert.rejects(solicitar(),{code:'ACCOUNT'});
  assert.deepEqual(await conteos(),antes);
  const prospecto=async()=>(await pool.execute('SELECT convertido,provincia_id FROM prospectos WHERE id=?',[crm.insertId]))[0];
  assert.deepEqual(await prospecto(),[{convertido:0,provincia_id:null}]);
  await pool.execute('UPDATE prospectos SET email=? WHERE id=?',[' '+ficha.email.toUpperCase()+' ',crm.insertId]);
  const alta=await solicitar();
  await verificarAlta(pool,alta.orderId,ficha,'web',1);
  assert.deepEqual(await prospecto(),[{convertido:1,provincia_id:ficha.provincia_id}]);
  const [vinculo]=await pool.execute('SELECT crm_id FROM arm_solicitudes WHERE pedido_id=?',[alta.orderId]);
  assert.deepEqual(vinculo,[{crm_id:crm.insertId}]);
  const despues=await conteos();
  assert.equal(despues.prospectos,antes.prospectos);
  assert.equal(despues.clientes,antes.clientes+1);
  // Otra sesión y otro intento, mismo comercio. Ninguno debe apropiarse del acuse ajeno.
  const comun={...profile,cuit:'30000003324',phone:'1100000332',email:'prueba332@example.invalid'};
  const confirmarEnOtraSesion=async()=>{
    const sesion={...cart,subject:ref(),attempt:ref()};
    const {proof,expires}=await run({action:'guestReview',profile:comun},sesion);
    return ()=>run({action:'guestConfirm',profile:comun,accepted:true,proof,expires},sesion);
  };
  const [izq,der]=await Promise.all([confirmarEnOtraSesion(),confirmarEnOtraSesion()]);
  const envios=await Promise.allSettled([izq(),der()]);
  for(const e of envios)if(e.status==='rejected'&&e.reason.code!=='ACCOUNT')throw e.reason;
  assert.equal(envios.filter(e=>e.status==='fulfilled'&&!e.value.recovered).length,1);
  assert.equal(envios.filter(e=>e.status==='rejected'&&e.reason.code==='ACCOUNT').length,1);
  const totales=await conteos();
  for(const t of ['prospectos','arm_oportunidades','clientes','pedido_preliminar','arm_solicitudes','carrito_invitado_acuses'])
    assert.equal(totales[t]-despues[t],1,t);
  console.log('PASS · Dos sesiones concurrentes para un mismo comercio dejan una sola alta y acuse privado.');
  console.log('PASS · Web. La coincidencia parcial no convierte ni duplica. CUIT, correo y teléfono normalizados recuperan un solo prospecto libre y completan su provincia.');
};
