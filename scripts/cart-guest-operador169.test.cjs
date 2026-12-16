'use strict';
// Cuentas y sesiones sintéticas en memoria. Archivos efímeros fuera del repositorio.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {gestionar}=require('./guest/fotos169/operador.cjs');
const huella=v=>createHash('sha256').update(v,'ascii').digest('hex');
function entorno(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fotos-169-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=s=>path.join(dir,s);
  const data={rows:[],sessions:[]};
  const api={data,file,calls:[],releases:0};
  let saved;
  const cx={
    async beginTransaction(){assert(!saved);saved=structuredClone(data)},
    async commit(){if(api.falla)throw Error('Falla simulada');saved=null},
    async rollback(){Object.assign(data,saved);saved=null},
    release(){assert(!saved);api.releases++},
    async execute(sql,args){
      api.calls.push({sql,args});
      assert(!sql.includes('operador.test'));
      const row=data.rows.find(r=>r.usuario===args[0]);
      if(sql.startsWith('SELECT id, activo,')){
        assert(sql.includes('clave_hash IS NOT NULL')&&sql.includes('alta_hash IS NOT NULL'));
        if(!row)return [[]];
        const {id,activo,alta_vence}=row;
        return [[{id,activo,alta_vence,configurada:+!!row.clave_hash,pendiente:+!!row.alta_hash}]];
      }
      assert(saved);
      if(sql.startsWith('INSERT INTO fotos_operadores_169')){
        assert(!/ON DUPLICATE|REPLACE/i.test(sql));
        if(row)throw Object.assign(Error('Error de ensayo'),{code:'ER_DUP_ENTRY'});
        const [usuario,alta_hash,alta_vence]=args;
        const id=data.rows.length+1;
        data.rows.push({id,usuario,activo:1,alta_hash,alta_vence,clave_hash:null,intentos:0,bloqueo_hasta:0});
        api.duranteAlta?.();
        return [{insertId:id}];
      }
      if(sql==='SELECT id FROM fotos_operadores_169 WHERE usuario=? FOR UPDATE')return [row?[{id:row.id}]:[]];
      if(sql.startsWith('UPDATE fotos_operadores_169 SET')){
        assert(sql.includes('clave_hash=NULL')&&sql.includes('intentos=0,bloqueo_hasta=0 WHERE id=?'));
        const [activo,alta_hash,alta_vence,id]=args;
        Object.assign(data.rows.find(r=>r.id===id),{activo,clave_hash:null,alta_hash,alta_vence,intentos:0,bloqueo_hasta:0});
        return [{affectedRows:1}];
      }
      if(sql==='DELETE FROM fotos_sesiones_169 WHERE operador_id=?'){
        data.sessions=data.sessions.filter(id=>id!==args[0]);
        return [{}];
      }
      throw Error('Consulta ajena a Fotos');
    }
  };
  const pool={getConnection:async()=>cx};
  api.run=(op,usuario='operador.test',destino)=>gestionar(pool,op,usuario,destino);
  return api;
}
test('Fotos · alta exclusiva, archivo privado, huella y vencimiento de 24 horas',async t=>{
  const a=entorno(t),file=a.file('uno'),before=Date.now();
  const r=await a.run('alta',' Operador.Test ',file);
  assert.equal(r.usuario,'operador.test');
  assert.equal(r.estado,'pendiente');
  assert(r.vence>=before+86400000&&r.vence<=Date.now()+86400000);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  const code=fs.readFileSync(file,'ascii');
  assert(/^[a-f0-9]{48}$/.test(code));
  assert(huella(code)===a.data.rows[0].alta_hash);
  assert(!JSON.stringify([a.calls,r]).includes(code));
  assert.deepEqual(await a.run('estado'),r);
  const prev=a.data.rows[0].alta_hash;
  await assert.rejects(a.run('alta','OPERADOR.TEST',a.file('otro')),{code:'EXISTS'});
  assert(!fs.existsSync(a.file('otro'))&&a.data.rows[0].alta_hash===prev);
  assert.equal(a.releases,3);
});
test('Fotos · sólo reiniciar invalida la activación anterior y revoca las sesiones de esa persona',async t=>{
  const a=entorno(t);
  const r=await a.run('alta',undefined,a.file('primera'));
  const row=a.data.rows[0],first=row.alta_hash;
  row.alta_vence=1;
  assert.equal((await a.run('estado')).estado,'vencido');
  await a.run('reiniciar',undefined,a.file('segunda'));
  assert(row.alta_hash&&row.alta_hash!==first);
  Object.assign(row,{clave_hash:'sintetica',alta_hash:null,alta_vence:null,intentos:3,bloqueo_hasta:123});
  a.data.sessions=[r.id,99,r.id];
  assert.equal((await a.run('estado')).estado,'activo');
  const reset=await a.run('reiniciar',undefined,a.file('tercera'));
  assert.equal(reset.id,r.id);
  assert.equal(reset.estado,'pendiente');
  assert(!row.clave_hash&&!row.intentos&&!row.bloqueo_hasta);
  assert(row.alta_hash===huella(fs.readFileSync(a.file('tercera'),'ascii')));
  assert.deepEqual(a.data.sessions,[99]);
});
test('Fotos · la baja deja sin sesión ni activación y no crea cuentas faltantes',async t=>{
  const a=entorno(t);
  assert.equal((await a.run('estado')).estado,'inexistente');
  await assert.rejects(a.run('reiniciar',undefined,a.file('sin-alta')),{code:'MISSING'});
  await assert.rejects(a.run('baja'),{code:'MISSING'});
  assert(!fs.existsSync(a.file('sin-alta')));
  const r=await a.run('alta',undefined,a.file('uno'));
  a.data.sessions=[r.id,42];
  const baja=await a.run('baja');
  assert.equal(baja.estado,'baja');
  assert.deepEqual(await a.run('estado'),baja);
  assert.deepEqual(a.data.sessions,[42]);
  const row=a.data.rows[0];
  assert(!row.alta_hash&&!row.alta_vence&&!row.clave_hash&&!row.activo);
});
test('Fotos · rechaza identificadores inválidos, rutas relativas, repositorios y sobrescritura',async t=>{
  const a=entorno(t);
  for(const id of ['ab','x'.repeat(65),'_operador','nombre@example.invalid','José','dos nombres'])
    await assert.rejects(a.run('alta',id,a.file('prueba')),{code:'INVALID'});
  await assert.rejects(a.run('estado',undefined,a.file('prueba')),{code:'INVALID'});
  await assert.rejects(a.run('alta',undefined,'activacion'),{code:'INVALID'});
  await assert.rejects(a.run('alta',undefined,path.join(__dirname,'activacion')),{code:'PATH'});
  const repo=a.file('repo');
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo,'.git'),'gitdir: ficticio');
  fs.symlinkSync(repo,a.file('atajo'),'dir');
  await assert.rejects(a.run('alta',undefined,a.file('atajo/archivo')),{code:'PATH'});
  fs.writeFileSync(a.file('previo'),'conservar');
  fs.symlinkSync(a.file('previo'),a.file('enlace'));
  for(const f of ['previo','enlace'])await assert.rejects(a.run('alta',undefined,a.file(f)),{code:'PATH'});
  assert.equal(fs.readFileSync(a.file('previo'),'ascii'),'conservar');
  assert.equal(a.calls.length,0);
});
test('Fotos · si aparece un archivo mientras se da el alta se revierte sin sobrescribirlo',async t=>{
  const a=entorno(t),f=a.file('concurrente');
  a.duranteAlta=()=>fs.writeFileSync(f,'previo');
  await assert.rejects(a.run('alta',undefined,f),{code:'PATH'});
  assert.equal(fs.readFileSync(f,'ascii'),'previo');
  assert.equal(a.data.rows.length,0);
});
test('Fotos · si no hay confirmación se retira el archivo de activación y se advierte',async t=>{
  const a=entorno(t),f=a.file('provisional');
  a.falla=true;
  await assert.rejects(a.run('alta',undefined,f),{code:'UNCERTAIN'});
  assert(!fs.existsSync(f));
  assert.equal(a.releases,1);
});
test('Fotos · la utilidad sin configuración válida termina antes de abrir una conexión',()=>{
  const script=require.resolve('./guest/fotos169/operador.cjs');
  for(const env of [{},{GUEST_CART_ENABLED:'1',DATABASE_NAME:'otra',DATABASE_USER:'ficticio'}]){
    const r=spawnSync(process.execPath,[script,'estado','operador.test'],{encoding:'utf8',env});
    assert.equal(r.status,1);
    assert.equal(r.stdout,'');
    assert.match(r.stderr,/configuración de conexión/);
    assert(!r.stderr.includes('operador.test'));
  }
});
