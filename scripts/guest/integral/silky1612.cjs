'use strict';
// Solo para la base efímera del ensayo. Por defecto se generan SKU y precios de prueba.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {ficha}=require('../erp/lista.test.cjs');
const {publicar}=require('../erp/lista.cjs');

const counts={Huawei:1,Motorola:30,Samsung:37,Xiaomi:31};
const brands=Object.keys(counts);
const byName=new Intl.Collator('es-AR',{numeric:true,sensitivity:'base'}).compare;
const order=(a,b)=>byName(a.brand,b.brand)||byName(a.model,b.model)||byName(a.sku,b.sku);
const pad=n=>String(n).padStart(3,'0');

function variants(){
  const file=process.env.SILKY_1612_HTML;
  let rows;
  if(file){
    // Solo texto de las cuatro celdas de la copia local, sin abrir el HTML en el navegador.
    assert(path.isAbsolute(file)&&path.extname(file)==='.html');
    const st=fs.lstatSync(file);
    assert(st.isFile()&&st.size<=1024*1024);
    const pattern=/<tr data-pos="(\d+)"><td>\d+<\/td><td>(\w+) ([a-zA-Z0-9 /+.-]{1,80})<\/td><td>([A-Z0-9]{7,30})<\/td><td>(\d{1,4}),(\d\d)<\/td><\/tr>/g;
    rows=Array.from(fs.readFileSync(file,'utf8').matchAll(pattern),([,pos,brand,model,sku,whole,fraction])=>
      ({brand,model,sku,cents:Number(whole+fraction),pos:Number(pos)}));
    rows.sort((a,b)=>a.pos-b.pos);
    assert(rows.every((r,i)=>r.pos===i+1&&r.cents>0));
  }else{
    rows=brands.flatMap((brand,i)=>Array.from({length:counts[brand]},(_,j)=>({
      brand,model:brand==='Samsung'&&j===19?'A20/A30':brand==='Samsung'&&j===29?'A30S':['P','G','A','Note '][i]+(j+1)
    }))).reverse().map((row,i)=>({...row,sku:'LAB1612'+pad(i),cents:i%4===0?225:110}));
  }
  assert.equal(rows.length,99);
  assert.equal(new Set(rows.map(r=>r.sku)).size,99);
  for(const brand of brands)assert.equal(rows.filter(r=>r.brand===brand).length,counts[brand]);
  assert.equal(rows.filter(r=>r.model==='A20/A30').length,1);
  assert.notDeepEqual(rows.map(r=>r.sku),rows.slice().sort(order).map(r=>r.sku));
  return rows;
}

async function seed(pool){
  assert.equal(process.env.GUEST_QUICK_V160,'1');
  const [[db]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(db.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(db.offline),1);
  assert(['OFF','DISABLED'].includes(db.eventos));
  const [[prior]]=await pool.query("SELECT version FROM carrito_invitado_lista_arm WHERE archivo='lista-sintetica' AND estado='activa'");
  const silky=variants();
  // Ensayar además una familia que cruza el corte de 120, con el modelo 2 antes del 10.
  const other=(id,n)=>Array.from({length:n},(_,j)=>({
    sku:'OTRO'+pad(id)+pad(j),brand:'Motorola',model:'G'+(n-j),cents:125
  }));
  const large=other(75,121);
  const groups=[[74,'Silky 2.0',silky],[75,'Línea extensa',large]];
  for(let n=0;n<17;n++)groups.push([76+n,'Muestra '+(n+1),other(76+n,n<12?4:3)]);
  const rows=groups.flatMap(([id,,products])=>products.map(p=>({...p,item:161200+id})));
  assert.equal(rows.length,283);
  const cx=await pool.getConnection();
  try{
    await cx.beginTransaction();
    try{
      await cx.query('INSERT INTO marcas (id,nombre) VALUES ?',[brands.map((label,i)=>[16120+i,label])]);
      await cx.query("INSERT INTO subcategorias (id,nombre,categoria_principal_id) VALUES (16120,'Protectores silicona',1)");
      await cx.query('INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
        [groups.map(([id,title])=>[161200+id,'Protector Diseño '+id+' - '+title,16120,0,1])]);
      await cx.query('INSERT INTO item_detalle (item_id,foto1_url) VALUES ?',
        [groups.map(([id])=>[161200+id,'productos/'+(161200+id)+'/portada/silky'+id])]);
      await cx.query('INSERT INTO item_fichas (item_id,revision,actual) VALUES ?',
        [groups.map(([id])=>[161200+id,1,JSON.stringify({descripcion:'Funda de silicona de ensayo.',sinonimos:['carcasa','funda']})])]);
      await cx.query('INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado) VALUES ?',
        [rows.map(p=>[p.sku,16120+brands.indexOf(p.brand),p.model,p.item,p.cents/100,'SALA',0])]);
      await cx.query('INSERT INTO ensayo_stock (sku,fisico,comprometido) VALUES ?',[rows.map(p=>[p.sku,102,2])]);
      await cx.commit();
    }catch(err){await cx.rollback();throw err}
    const prices=rows.map(p=>({sku:p.sku,unit_cents:p.cents,step:1}));
    const status=await publicar(cx,ficha(prices,{version:(Number(prior.version)+1)+'.0'}),'lista-sintetica');
    assert.equal(status.estado,'activa',status.motivo);
  }finally{cx.release()}
  return {silky:silky.sort(order),large:large.sort(order),brands};
}

module.exports={seed,variants};
