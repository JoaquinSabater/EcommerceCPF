'use strict';
// Catálogo efímero de ensayo. Referencias, imágenes, precios y ventas ficticios.
// Las 7 líneas Silky de la familia Silicona ya están en el banco anterior.
const assert=require('node:assert/strict');
const {ficha}=require('../erp/lista.test.cjs');
const {publicar}=require('../erp/lista.cjs');
const {foto:fotoSilky}=require('./silky164.cjs');
const silicone=1641,plain=1642,pattern=1643;
const extra=[
  [108,'CURVY',silicone,6],[111,'URBAN CASE',silicone,4],[66,'SLIDER SILICON',silicone,4],
  [77,'Soft Cam',silicone,3],[69,'CARD HOLDER',silicone,1],[72,'Rainbow Slider',silicone,1],
  [159,'MagSafe Paris',pattern,20],[92,'Glow Case',plain,12],[116,'MAGSAFE PLUS',plain,30],
  [57,'FUNDA ENERGY COLOR',pattern,24],[145,'MACARON',pattern,11],[132,'Bubble Case',plain,5]
];
const existing=[[74,100],[63,23],[73,18],[126,6],[114,1],[40,10],[71,5]];
const pad=n=>String(n).padStart(3,'0');
const sku=(id,n,prefix='SILKY')=>prefix+pad(id)+pad(n);
const item=id=>16700+id;
const models=[
  [1,'S25 ULTRA'],[1641,'G14'],[1,'A16'],[1641,'G2'],[1,'A5'],[1643,'iPhone 12'],
  [1643,'iPhone 11'],[1642,'Redmi Note 10'],[1642,'Redmi Note 9'],[1641,'G52']
];
async function seed(pool){
  const [[db]]=await pool.query(`SELECT DATABASE() base, @@global.skip_networking offline,
    @@global.event_scheduler eventos,
    DATE_FORMAT(DATE(UTC_TIMESTAMP()-INTERVAL 3 HOUR)-INTERVAL 14 DAY,'%Y-%m-%d') desde,
    DATE_FORMAT(DATE(UTC_TIMESTAMP()-INTERVAL 3 HOUR)-INTERVAL 1 DAY,'%Y-%m-%d') hasta`);
  assert.match(db.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(db.offline),1);
  assert(['OFF','DISABLED'].includes(db.eventos));
  assert.equal(process.env.GUEST_BROWSE_V164,'1');
  const [[prior]]=await pool.query("SELECT filasJson,version FROM carrito_invitado_lista_arm WHERE archivo='lista-sintetica' AND estado='activa'");
  // La última publicación deja fuera artículos genéricos de otros ensayos.
  // Los tres diseños Silky ajenos a la consulta permanecen en la lista.
  const products=JSON.parse(prior.filasJson).filter(p=>/^SILKY\d{6}$/.test(p.sku))
    .map(({sku,centavos,minimo})=>({sku,unit_cents:centavos,step:minimo}));
  assert.equal(products.length,283);
  const expected=new Set(existing.flatMap(([id,count])=>Array.from({length:count},(_,i)=>sku(id,i+1))));
  assert.equal(expected.size,163);
  const articles=[],stock=[],sales=[];
  for(const [id,,,count] of extra)for(let n=1;n<=count;n++){
    const code=sku(id,n,'SILIC'),[brand,model]=models[n-1]??[1,'A'+(n+30)];
    expected.add(code);
    articles.push([code,brand,model,item(id),1.25,'SALA',0]);
    stock.push([code,102,2]);
    sales.push([code,db.desde,db.hasta,n,125*n,1,1,1,1]);
    products.push({sku:code,unit_cents:125,step:1});
  }
  assert.equal(articles.length,121);
  assert.equal(expected.size,284);
  const cx=await pool.getConnection();
  try{
    await cx.beginTransaction();
    try{
      await cx.query('INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
        [extra.map(([id,title,family])=>[item(id),'Protector Diseño '+id+' - '+title,family,0,1])]);
      await cx.query('INSERT INTO item_detalle (item_id,foto1_url) VALUES ?',
        [extra.map(([id])=>[item(id),'productos/'+item(id)+'/portada/silicona'+id])]);
      await cx.query('INSERT INTO item_fichas (item_id,revision,actual) VALUES ?',
        [extra.map(([id,title])=>[item(id),1,JSON.stringify({descripcion:'Funda de silicona '+title+' de ensayo.',sinonimos:['carcasa','funda']})])]);
      await cx.query('INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado) VALUES ?',[articles]);
      await cx.query('INSERT INTO ensayo_stock (sku,fisico,comprometido) VALUES ?',[stock]);
      await cx.query('INSERT INTO ensayo_admisibles (sku) VALUES ?',[stock.map(([code])=>[code])]);
      await cx.query(`INSERT INTO carrito_invitado_ranking_arm
        (sku,desde,hasta,unidades,centavos,continuidad,dispersion,cobertura,verificado) VALUES ?`,[sales]);
      await cx.query("UPDATE carrito_invitado_ranking_arm SET verificado=1 WHERE sku LIKE 'SILKY%'");
      await cx.commit();
    }catch(e){await cx.rollback();throw e}
    const status=await publicar(cx,ficha(products,{version:(Number(prior.version)+1)+'.0'}),'lista-sintetica');
    assert.equal(status.estado,'activa',status.motivo);
  }finally{cx.release()}
  return {expected,shared:sku(74,4),top:[2,3,1,7,6].map(n=>sku(74,n)),from:db.desde,through:db.hasta};
}
function foto(url){
  const number=Number(/\/portada\/silicona(\d+)\.jpg$/.exec(url)?.[1]);
  const index=extra.findIndex(([id])=>id===number);
  if(index<0)return fotoSilky(url);
  const colors=['#2e779b','#2f5758','#6f689e','#d68586','#ba7c2f','#b37390','#4f6d97','#639574','#3d8e89','#c57349','#9e709e','#518cc9'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140">
    <rect width="140" height="140" fill="#f5f8fc"/>
    <g transform="rotate(8 70 70)">
    <rect x="35" y="9" width="70" height="122" rx="15" fill="${colors[index]}" stroke="#122035" stroke-width="1.6"/>
    <g fill="#122035" stroke="#fff" stroke-width="1.5"><circle cx="49" cy="23" r="7"/><circle cx="49" cy="40" r="7"/><circle cx="63" cy="31.5" r="7"/></g>
    <text x="70" y="84" fill="white" font-size="18" font-weight="bold" text-anchor="middle" font-family="Arial">${number}</text>
    </g></svg>`;
}
module.exports={seed,foto};
