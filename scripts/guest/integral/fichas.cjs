'use strict';
// Pruebas de integración en la base descartable del simulador, exclusivamente sintéticas.
const assert=require('node:assert/strict');
const sku=n=>'QALAB'+String(n).padStart(4,'0');
const text=(descripcion,sinonimos=[])=>JSON.stringify({descripcion,sinonimos});
const pending=text('Texto pendiente confidencial',['ornitorrinco','confidencial']);
async function offline(pool){
  const [[d]]=await pool.query('SELECT DATABASE() AS db,@@global.skip_networking AS offline');
  assert(/^tienda_[a-f0-9]{16}$/.test(d.db)&&Number(d.offline)===1);
}
async function fixtures(pool){
  await offline(pool);
  await pool.query("INSERT INTO subcategorias VALUES (7,'Otros accesorios',1)");
  const extras=[
    [60,'Stickers',7],[61,'Vidrio Privacy',6],[62,'Popsocket',7],[63,'Anillo',7],
    [64,'Accesorio tradicional',7],[65,'Accesorio neutro',7],[66,'Sin descripción',7],
    [67,'Diseño de ensayo B',5],[68,'Diseño de ensayo C',5],[69,'Diseño de ensayo D',5]
  ];
  await pool.query('INSERT INTO items(id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
    [extras.map(x=>[...x,0,1])]);
  for(const [i,[id]] of extras.entries()){
    await pool.execute('UPDATE articulos SET item_id=? WHERE codigo_interno=?',[id,sku(10+i)]);
  }
  // Carga exigente. Para las variantes restantes, una ficha distinta por código.
  // Los casos de herencia y de ausencia de ficha se conservan en las primeras filas.
  for(let first=20;first<=1617;first+=200){
    const group=Array.from({length:Math.min(200,1618-first)},(_,i)=>first+i);
    await pool.query('INSERT INTO items(id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
      [group.map(n=>[10000+n,'Diseño experimental '+n,5,0,1])]);
    await pool.query('INSERT INTO item_fichas(item_id,revision,actual) VALUES ?',
      [group.map(n=>[10000+n,1,text('Funda flexible de ensayo '+n+'. '+('Acabado liso con bordes laterales reforzados. '.repeat(6)),
        ['carcasa','case','protector trasero','cubierta flexible','cobertor'])])]);
  }
  await pool.query("UPDATE articulos SET item_id=10000+CAST(RIGHT(codigo_interno,4) AS UNSIGNED) WHERE codigo_interno BETWEEN 'QALAB0020' AND 'QALAB1617'");
  await pool.query('INSERT INTO item_detalle(item_id,descripcion) VALUES ?',
    [extras.map(([id])=>[id,id===64?'Clip de escritorio articulado':id===65?'Cierre plegable de viaje':id===60?'Texto obsoleto':null])]);
  await pool.query('INSERT INTO item_fichas (item_id,revision,actual,propuesta) VALUES ?', [[
    [1,1,text('Cubierta flexible para el dorso.',['funda','carcasa','case','cobertor flexible']),pending],
    [53,1,text('Protección de cámara para el equipo.',['protector de cámara','protector de lente']),null],
    [60,1,text('Adhesivos para decorar el dorso del equipo.',['calcomanías','calcos autoadhesivos']),pending],
    [61,1,text('Filtro lateral para reducir la visibilidad de la pantalla.',['vidrio de privacidad']),null],
    [62,1,text('Permite sujetar el celular con un dedo.',['agarre para el dedo']),null],
    [63,1,text('Anillo de agarre para el dedo.'),null],
    [65,1,null,pending]
  ]]);
}

async function queries({p,pool}){
  await offline(pool);
  const [[counts]]=await pool.query("SELECT COUNT(*) AS refs, COUNT(DISTINCT a.item_id) AS items,COUNT(DISTINCT IF(f.actual IS NULL,NULL,a.item_id)) AS sheets FROM articulos a LEFT JOIN item_fichas f ON f.item_id=a.item_id WHERE a.codigo_interno LIKE 'QALAB%'");
  assert.equal(Number(counts.refs),1617);assert(Number(counts.sheets)>1600);
  console.log('VOLUMEN ·',counts.refs,'SKU de ensayo,',counts.items,'ítems,',counts.sheets,'fichas aprobadas sintéticas.');
  const get=async(q,cursor)=>p.evaluate(async ({q,cursor})=>{
    const res=await fetch('/api/invitado/productos',{method:'POST',cache:'no-store',credentials:'omit',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({q,cursor})});
    return {...await res.json(),code:res.status};
  },{q,cursor});
  const expect=async(q,ids)=>{
    const result=await get(q);
    assert.equal(result.code,200);
    assert.deepEqual(result.products.map(r=>r.sku).sort(),ids.map(sku).sort(),q);
    assert(!/ornitorrinco|confidencial|propuesta|sinonimos|synonyms|texto obsoleto|usuario_id/i.test(JSON.stringify(result)));
    return result;
  };
  for(const q of ['Funda A57','Carcasa A57','Case A57'])await expect(q,[1,2,3,4]);
  for(const q of ['Calcos para pegar atrás del celular','Calcomanías'])await expect(q,[10]);
  await expect('Vidrio para que no vean mi pantalla',[11]);
  await expect('Soporte para agarrar el celular con el dedo',[12,13]);
  await expect('carcasa A56',[]);await expect('funda A57s',[9]);
  await expect('funda A5',[]);
  await expect('A57 cobertor flexible',[2,3,4]);
  console.log('PASS · Siete ejemplos de búsqueda sobre fichas del ERP ficticio. No se mezclaron A56, A57s o A5. Tres variantes heredan la misma ficha.');
  await expect('articulado escritorio',[14]);
  await expect('plegable viaje',[15]);
  await expect(sku(16),[16]);
  await expect('ornitorrinco',[]);await expect('obsoleto',[]);
  const before=await get('');
  assert(before.next&&before.products.length===24);
  if(process.env.GUEST_GALLERY_V153==='1'){
    assert(before.details.length<before.products.length);
    assert.equal(before.products[1].detail,before.products[2].detail);
    assert.equal(before.details[before.products.find(it=>it.sku===sku(10)).detail].commercial,'Adhesivos para decorar el dorso del equipo.');
  }
  await pool.execute('UPDATE item_fichas SET revision=revision+1,propuesta=? WHERE item_id=60',[text('Borrador de prueba',['zafiro'])]);
  await expect('zafiro',[]);await expect('Calcomanías',[10]);
  assert.equal((await get('',before.next)).code,200);
  await pool.execute('UPDATE item_fichas SET actual=?,propuesta=NULL,revision=revision+1 WHERE item_id=60',
    [text('Adhesivos <b>decorativos</b> del equipo.',['zafiro editorial','calcomanías'])]);
  assert.equal((await get('',before.next)).code,409);
  await expect('zafiro',[10]);await expect('autoadhesivos',[]);
  const after=await get('');
  assert.notEqual(before.revision,after.revision);
  if(after.details)assert.equal(after.details[after.products.find(it=>it.sku===sku(10)).detail].commercial,'Adhesivos decorativos del equipo.');
  console.log('PASS · Sin ficha, sin texto, respaldo histórico y propuesta pendiente. La edición aprobada actualiza la búsqueda, descarta el término retirado e invalida la página anterior.');
}
module.exports={fixtures,queries};
