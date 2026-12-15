'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {approvedText,readSheets} = require('../src/lib/guestSheets.ts');

const ficha = (descripcion, ...sinonimos) => ({descripcion, sinonimos});

// Emula la proyección pública de dos consultas de lectura. El estado editorial se
// mantiene separado para verificar que jamás se solicite una propuesta pendiente.
function fixture(rows, intercept) {
  const calls = [];
  const db = {
    async execute(sql, params) {
      assert.match(sql,/^SELECT /i);
      assert.doesNotMatch(sql,/\b(?:propuesta|revision|usuario_id|actualizada)\b|\w+\.\*/i);
      assert.match(sql,/LEFT JOIN item_fichas f ON f\.item_id=i\.id/i);
      assert.match(sql,/f\.actual IS NULL THEN pic\.descripcion/i);
      assert.match(sql,/COALESCE\(pic\.contenido_especial,0\)=0 AND i\.disponible=1/i);
      assert.match(sql,/JSON_TABLE\(\?/i);
      assert.equal(params.length,1);
      const ids = JSON.parse(params[0]);
      const content = / AS approved\b/i.test(sql);
      const gallery = /pic\.foto_portada/.test(sql);
      const call = {ids,content,gallery};
      calls.push(call);
      const result = ids.map(item_id => {
        const src = rows[item_id];
        const approved = src.actual == null ? null : JSON.stringify(src.actual);
        const legacy = approved === null ? src.descripcion ?? null : null;
        const visible = {approved,legacy,...(gallery ? src.photos : {})};
        const tag = createHash('sha256').update(JSON.stringify(visible)).digest('hex');
        return {item_id,tag,...(content ? visible : {})};
      });
      return [intercept ? intercept(call,result,calls.length) : result];
    }
  };
  return {db,calls};
}

test('Fichas · solo contenido vigente, texto seguro y respaldo exclusivamente si falta la ficha',()=>{
  const current = ficha(' <b>Funda</b>\n transparente\u0000 ', '  case ', 'case','<em>protector</em>',{},null,1,' ');
  current.propuesta = ficha('Pendiente','reservado');
  for(const data of [current,JSON.stringify(current)]) {
    const result = approvedText(data,'Anterior');
    assert.deepEqual(result,{commercial:'Funda transparente',synonyms:['case','protector']});
    assert(Object.isFrozen(result.synonyms));
  }
  for(const absent of [null,undefined]) {
    assert.deepEqual(approvedText(absent,'<p>Descripción   anterior</p>'),{commercial:'Descripción anterior',synonyms:[]});
    assert.deepEqual(approvedText(absent,null),{commercial:'',synonyms:[]});
  }
  for(const corrupted of ['{mal','null','[]',42,{descripcion:[],sinonimos:'sin aprobar'}]) {
    assert.deepEqual(approvedText(corrupted,'Texto alternativo'),{commercial:'',synonyms:[]});
  }
});

test('Fichas · límites de 5000 caracteres y 50 sinónimos de 120 sin cortar caracteres Unicode',()=>{
  const aliases = Array.from({length:52},(_,i)=>String(i).padStart(2,'0')+'📦'.repeat(125));
  const sheet = approvedText(ficha('📦'.repeat(5100),...aliases),null);
  assert.equal(sheet.commercial,'📦'.repeat(5000));
  assert.equal(sheet.synonyms.length,50);
  assert.equal(sheet.synonyms.at(-1),'49'+'📦'.repeat(118));
});

test('Fichas · variantes comparten ítem, la propuesta no invalida y una aprobación refresca solo lo cambiado',async()=>{
  const src = {
    1:{actual:ficha('Protector','case'),propuesta:ficha('Pendiente'),descripcion:'Antigua'},
    2:{actual:null,descripcion:'Respaldo',propuesta:ficha('Pendiente')},
    3:{}
  };
  const {db,calls} = fixture(src);
  const first = await readSheets(db,[3,1,2,1,3,3]);
  assert.deepEqual(calls.map(x=>x.ids),[[1,2,3],[1,2,3]]);
  assert.equal(first.entries.size,3);
  assert.equal(first.entries.get(1).commercial,'Protector');
  assert.equal(first.entries.get(2).commercial,'Respaldo');
  assert.equal(first.entries.get(3).commercial,'');
  assert(Object.isFrozen(first.entries.get(1)));
  src[1].descripcion='Cambio de descripción antigua';
  src[1].propuesta=ficha('Otra propuesta');
  const second = await readSheets(db,[1,2,3]);
  assert.equal(second.edition,first.edition);
  assert.equal(calls.length,3);
  assert.strictEqual(second.entries.get(1),first.entries.get(1));
  src[1].actual=ficha('Protector','carcasa');
  const third = await readSheets(db,[3,1,2]);
  assert.notEqual(third.edition,first.edition);
  assert.deepEqual(third.entries.get(1).synonyms,['carcasa']);
  assert.strictEqual(third.entries.get(2),first.entries.get(2));
  assert.deepEqual(calls.at(-1).ids,[1]);
  src[2].descripcion='Nuevo respaldo';
  const fourth = await readSheets(db,[1,2,3]);
  assert.notEqual(fourth.edition,third.edition);
  assert.equal(fourth.entries.get(2).commercial,'Nuevo respaldo');
  assert.deepEqual(calls.at(-1).ids,[2]);
  const other = fixture(src);
  await readSheets(other.db,[1,2,3]);
  assert.equal(other.calls.length,2);
});

test('Fichas · fotografía nueva y cambio de modo invalidan la copia en memoria',async()=>{
  const src={1:{actual:ficha('Estuche'),photos:{cover:'foto2_url',photo2:'muestra'}}};
  const project = ({photo2})=>({image:photo2,images:[photo2]});
  const {db,calls}=fixture(src);
  const plain=await readSheets(db,[1]);
  const gallery=await readSheets(db,[1],project);
  assert.notEqual(plain.edition,gallery.edition);
  assert.deepEqual(gallery.entries.get(1).images,['muestra']);
  assert(Object.isFrozen(gallery.entries.get(1).images));
  src[1].photos.photo2='nueva';
  const changed=await readSheets(db,[1],project);
  assert.notEqual(changed.edition,gallery.edition);
  assert.equal(changed.entries.get(1).image,'nueva');
  const restored=await readSheets(db,[1]);
  assert.equal(restored.edition,plain.edition);
  assert(!('images' in restored.entries.get(1)));
  assert.deepEqual(calls.filter(c=>c.content).map(c=>c.gallery),[false,true,true,false]);
});

test('Fichas · consulta de huellas agrupada y lotes de contenido acotados para 1617 ítems',async()=>{
  const ids=Array.from({length:1617},(_,i)=>i+1);
  const {db,calls}=fixture(Object.fromEntries(ids.map(id=>[id,{actual:ficha('Muestra '+id)}])));
  const page=await readSheets(db,[...ids,...ids]);
  assert.equal(page.entries.size,1617);
  assert.deepEqual(calls.map(c=>c.ids.length),[1617,400,400,400,400,17]);
  await readSheets(db,ids);
  assert.equal(calls.length,7);
  assert.equal(calls.at(-1).content,false);
});

test('Fichas · una aprobación entre huellas y lectura provoca un único reintento coherente',async()=>{
  const src={1:{actual:ficha('Anterior')}};
  const {db,calls}=fixture(src,(_,result,n)=>{
    if(n===1)src[1].actual=ficha('Aprobada');
    return result;
  });
  const sheet=await readSheets(db,[1]);
  assert.equal(sheet.entries.get(1).commercial,'Aprobada');
  assert.deepEqual(calls.map(x=>x.content),[false,true,false,true]);
  const cached=await readSheets(db,[1]);
  assert.strictEqual(sheet.entries.get(1),cached.entries.get(1));
  assert.equal(calls.length,5);
});

test('Fichas · rechaza después del segundo corte inconsistente y propaga fallos normales sin repetir',async()=>{
  const src={1:{},2:{}};
  for(const mutate of [
    (c,r)=>r.slice(1),
    (c,r)=>[r[0],r[0]],
    (c,r)=>[{...r[0],item_id:3},r[1]],
    (c,r)=>[{...r[0],tag:'incompleta'},r[1]],
    (c,r)=>c.content?[{...r[0],tag:'e'.repeat(64)},r[1]]:r,
    (c,r)=>c.content?[r[0],r[0]]:r,
    (c,r)=>c.content?[]:r
  ]){
    const {db,calls}=fixture(src,mutate);
    await assert.rejects(readSheets(db,[1,2]));
    assert.equal(calls.filter(x=>!x.content).length,2);
  }
  const {db,calls}=fixture(src,()=>{throw Error('Lectura interrumpida')});
  await assert.rejects(readSheets(db,[1]),/Lectura interrumpida/);
  assert.equal(calls.length,1);
});

test('Fichas · sin consultas para lista vacía, identidad inválida o volumen fuera de rango',async()=>{
  const {db,calls}=fixture({});
  assert.deepEqual(await readSheets(db,[]),{entries:new Map(),edition:'empty'});
  for(const ids of [[0],[-1],[1.1],['1'],[NaN],[Number.MAX_SAFE_INTEGER+1],Array.from({length:10001},(_,i)=>i+1)]){
    await assert.rejects(readSheets(db,ids),/Identidad de ítem inválida/);
  }
  assert.equal(calls.length,0);
});
