'use strict';
// 1.6.7 · Sólo contra el MySQL temporal de mysql/aislado.py. Sin carga externa de imágenes.
const assert=require('node:assert/strict');

module.exports=async(pool,load)=>{
  const {readPhotos,savePhoto}=load('@/lib/adminPhotos167');
  const sql=async(stmt,values=[])=>(await pool.execute(stmt,values))[0];
  const [server]=await sql('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(server.base,/^prueba_[0-9a-f]{16}$/);
  assert.equal(Number(server.offline),1);
  await pool.query('ALTER TABLE item_detalle ADD foto2_url VARCHAR(255), ADD foto3_url VARCHAR(255), ADD foto4_url VARCHAR(255)');
  await sql("INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES (9,'Prueba sin detalle',5,0,1)");
  const id=(n,t,hex)=>'productos/'+n+'/'+t+'/img_'+hex.repeat(32);
  const gallery=(n,hex)=>id(n,'galeria',hex);
  const cover=(n,hex)=>id(n,'portada',hex);
  const url=key=>'https://res.cloudinary.com/dpltz52z9/image/upload/f_jpg,q_auto,c_limit,w_1600/'+key+'.jpg';
  const row=async n=>(await sql('SELECT * FROM item_detalle WHERE item_id=?',[n]))[0];
  const products=()=>sql('SELECT * FROM articulos ORDER BY codigo_interno');
  const prices=await products();
  const read=n=>readPhotos(pool,n);
  const save=(v,k,p)=>savePhoto(pool,v.itemId,v.version,k,p);
  const assertRace=async(proposals)=>{
    const attempts=await Promise.allSettled(proposals);
    assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
    assert.deepEqual(attempts.filter(r=>r.status==='rejected').map(r=>r.reason.code),['CONFLICT']);
    return attempts.find(r=>r.status==='fulfilled').value;
  };

  const empty=await read(9);
  assert.match(empty.version,/^[0-9a-f]{64}$/);
  assert.deepEqual(empty.photos,{cover:null,photo:null,photo2:null,photo3:null,photo4:null});
  assert.equal(await row(9),undefined);
  await assert.rejects(read(91),{code:'MISSING'});
  await assert.rejects(savePhoto(pool,91,empty.version,'cover',cover(91,'1')),{code:'MISSING'});
  for(const bad of [null,0,-1,1.1,'9',Number.MAX_SAFE_INTEGER]){
    await assert.rejects(read(bad),{code:'INVALID'});
    await assert.rejects(savePhoto(pool,bad,empty.version,'photo',gallery(9,'1')),{code:'INVALID'});
  }
  const fresh=await assertRace([save(empty,'cover',cover(9,'a')),save(empty,'cover',cover(9,'b'))]);
  assert.equal((await sql('SELECT COUNT(*) n FROM item_detalle WHERE item_id=9'))[0].n,1);
  assert.notEqual(fresh.version,empty.version);
  assert.deepEqual(await read(9),fresh);
  const created=await row(9);
  assert([cover(9,'a'),cover(9,'b')].includes(created.foto_portada));
  assert.equal(fresh.photos.cover,url(created.foto_portada));
  assert.equal(created.descripcion,null);
  assert.equal(created.foto1_url,null);
  console.log('PASS · Sin detalle, dos cargas simultáneas dejan una sola fila y una versión válida. Ítem inexistente rechazado.');

  await sql(`UPDATE item_detalle SET foto_portada='foto3_url', foto1_url='https://example.invalid/foto',
    foto2_url='productos/2/galeria/otro',foto3_url=?,foto4_url='productos/1/galeria/oferta' WHERE item_id=1`,[gallery(1,'1')]);
  const previous=await read(1);
  assert.deepEqual(previous.photos,{cover:url(gallery(1,'1')),photo:null,photo2:null,photo3:url(gallery(1,'1')),photo4:null});
  await sql("UPDATE item_detalle SET foto1_url='referencia invalida de prueba' WHERE item_id=1");
  const current=await read(1);
  assert.deepEqual(previous.photos,current.photos);
  assert.notEqual(previous.version,current.version);
  await assert.rejects(save(previous,'photo',gallery(1,'a')),{code:'CONFLICT'});
  const before=await row(1);
  for(const [slot,key] of [['descripcion',gallery(1,'2')],['__proto__',gallery(1,'2')],['constructor',gallery(1,'2')],
    ['photo1',gallery(1,'2')],['cover',gallery(1,'2')],['photo4',cover(1,'2')],['photo',gallery(2,'2')],
    ['photo',null],['photo',''],['photo',url(gallery(1,'1'))],['photo',gallery(1,'x')],['photo',gallery(1,'1')+'.jpg']]){
    await assert.rejects(save(current,slot,key),{code:'INVALID'});
  }
  await assert.rejects(savePhoto(pool,1,'','photo',gallery(1,'2')),{code:'INVALID'});
  assert.deepEqual(await row(1),before);
  console.log('PASS · Referencias ajenas o no publicables se ocultan y los cambios en origen invalidan la versión anterior.');

  const parallel=await assertRace([save(current,'photo',gallery(1,'b')),save(current,'photo2',gallery(1,'c'))]);
  assert.deepEqual(await read(1),parallel);
  const once=await row(1);
  const changes=Object.keys(once).filter(k=>once[k]!==before[k]);
  assert.equal(changes.length,1);
  assert(['foto1_url','foto2_url'].includes(changes[0]));
  let result=parallel;
  for(const [slot,field,key] of [
    ['photo','foto1_url',gallery(1,'2')],['photo2','foto2_url',gallery(1,'3')],
    ['photo3','foto3_url',gallery(1,'4')],['photo4','foto4_url',gallery(1,'5')],['cover','foto_portada',cover(1,'6')]
  ]){
    const prior=await row(1);
    result=await save(result,slot,key);
    assert.equal(result.photos[slot],url(key));
    assert.deepEqual(await row(1),{...prior,[field]:key});
    assert.deepEqual(await read(1),result);
  }
  assert.deepEqual(await products(),prices);
  console.log('PASS · Cinco posiciones independientes y concurrencia. Se conservaron las demás fotos, las descripciones y los precios.');

  // Cambio ajeno en la misma transacción. El guardado debe revertirse por completo.
  const expected=await row(1);
  await pool.query("CREATE TRIGGER ensayo_foto BEFORE UPDATE ON item_detalle FOR EACH ROW SET NEW.foto1_url='inconsistente'");
  await assert.rejects(save(result,'cover',cover(1,'9')),{code:'CONFLICT'});
  assert.deepEqual(await row(1),expected);
  // Simular una estructura antigua que permite más de un detalle por ítem.
  await pool.query('ALTER TABLE item_detalle ADD INDEX ensayo_item (item_id)');
  await pool.query('ALTER TABLE item_detalle DROP PRIMARY KEY');
  await sql('INSERT INTO item_detalle (item_id,foto1_url) VALUES (1,?)',[gallery(1,'a')]);
  const two=()=>sql('SELECT * FROM item_detalle WHERE item_id=1 ORDER BY foto1_url');
  const originals=await two();
  assert.equal(originals.length,2);
  await assert.rejects(read(1),{code:'CONFLICT'});
  await assert.rejects(save(result,'cover',cover(1,'7')),{code:'CONFLICT'});
  assert.deepEqual(await two(),originals);
  assert.deepEqual(await products(),prices);
  console.log('PASS · Una modificación inesperada revierte la transacción. Dos detalles del mismo ítem impiden consultar o guardar.');
};
