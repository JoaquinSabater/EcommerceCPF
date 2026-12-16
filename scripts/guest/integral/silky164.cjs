'use strict';
// 1.6.4 · Reproducción sintética de la distribución por diseño de «funda silky».
// No contiene códigos comerciales, transacciones, fotos ni datos de clientes.
const assert=require('node:assert/strict');
const {ficha}=require('../erp/lista.test.cjs');
const {publicar}=require('../erp/lista.cjs');

const silicone=1641,plain=1642,pattern=1643;
const designs=[
  [74,'Silky 2.0',silicone,100],
  [82,'Silky 1mm transparente',plain,105],
  [94,'Silky Strass',pattern,11],
  [63,'SILKY 1.8 CON FRASES',silicone,23],
  [73,'Silky Line',silicone,18],
  [126,'Silky Sling',silicone,6],
  [114,'SILKY FANTASY',silicone,1],
  [76,'Silky Line Clear',plain,3],
  [40,'SILKY 2.5 CON FRASES Y DIBUJOS',silicone,10],
  [71,'Silky FE',silicone,5]
];
const models=(brand,list)=>list.map(model=>[brand,model]);
const devices=[
  ...models(1,['S25 ULTRA','A16','S22 ULTRA','A55','A30S/A50','A57']),
  ...models(1641,['G35']),
  ...models(1,[
    'A56','A54','A53','A52','A51','A37','A36','A35','A34','A33','A32','A31','A26','A25','A24','A23',
    'A22','A21S','A17','A15','A14','A13','A12','A11','A10','A06','A05','A04','A03','S25','S25 PLUS',
    'S24','S24 ULTRA','S24 FE','S23','S23 FE','S23 ULTRA','S22','S21','S21 FE','S20 FE','A20S','A05S'
  ]),
  ...models(1641,[
    'G04','G05','G13','G14','G15','G22','G23','G24','G30','G31','G32','G34','G41','G42','G52','G53',
    'G54','G55','G60','G71','G72','G73','G75','G84','G85'
  ]),
  ...models(1642,[
    'Redmi Note 10','Redmi Note 10 Pro','Redmi Note 11','Redmi Note 11 Pro','Redmi Note 12','Redmi Note 12 Pro',
    'Redmi Note 13','Redmi Note 13 Pro','Redmi Note 14','Redmi Note 14 Pro 4G/5G','Redmi 10','Redmi 10C',
    'Redmi 12','Redmi 12C','Redmi 13','Redmi 13C','Redmi 14C','Redmi 15','Poco X5','Poco X6'
  ]),
  ...models(1643,[
    'iPhone 12','iPhone 13','iPhone 13 Pro','iPhone 14','iPhone 14 Pro','iPhone 15','iPhone 15 Pro Max',
    'iPhone 16','iPhone 16 Pro','iPhone 17'
  ])
];
const pad=n=>String(n).padStart(3,'0');
const code=(id,n)=>'SILKY'+pad(id)+pad(n);
const item=id=>16400+id;

// Así los cinco primeros difieren tanto del orden de código como de ambos
// órdenes simples. El líder ficticio agotado no debe entrar en los resultados.
const leaders=new Map([
  [1,[800,95]], [2,[900,250]], [3,[860,95]], [6,[600,305]], [7,[585,350]],
  [8,[730,95]], [9,[725,95]]
]);

async function seed(pool){
  assert.equal(process.env.GUEST_BROWSE_V164,'1');
  assert.equal(process.env.GUEST_QUICK_V160,'1');
  const [[db]]=await pool.query(`SELECT DATABASE() base, @@global.skip_networking offline,
    @@global.event_scheduler eventos,
    DATE_FORMAT(DATE(UTC_TIMESTAMP()-INTERVAL 3 HOUR)-INTERVAL 14 DAY,'%Y-%m-%d') desde,
    DATE_FORMAT(DATE(UTC_TIMESTAMP()-INTERVAL 3 HOUR)-INTERVAL 1 DAY,'%Y-%m-%d') hasta`);
  assert.match(db.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(db.offline),1);
  assert(['OFF','DISABLED'].includes(db.eventos));
  const [[brand]]=await pool.execute('SELECT nombre FROM marcas WHERE id=1');
  assert.equal(brand.nombre,'Samsung');
  const [[prior]]=await pool.query("SELECT filasJson,version FROM carrito_invitado_lista_arm WHERE archivo='lista-sintetica' AND estado='activa'");
  const products=JSON.parse(prior.filasJson).map(({sku,centavos,minimo})=>({sku,unit_cents:centavos,step:minimo}));
  assert.equal(devices.length,105);
  const articles=[],stock=[],sales=[];
  function add(id,n,brandId,model,units,cents,empty=false){
    const sku=code(id,n);
    articles.push([sku,brandId,model,item(id),cents/100,'SALA',0]);
    stock.push([sku,empty?2:502,2]);
    sales.push([sku,db.desde,db.hasta,units,units*cents,1,1,1,1]);
    products.push({sku,unit_cents:cents,step:1});
  }
  for(const [i,[id,,,count]] of designs.entries()){
    for(let n=1;n<=count;n++){
      const [brandId,label]=devices[n-1];
      const model=n===4&&id===74?'A20/A30':n===4&&id===82?'A20/ A30':label;
      const [units,cents]=(id===74&&leaders.get(n))||[400-25*i-n,id===74?95:100+10*i];
      add(id,n,brandId,model,units,cents);
    }
  }
  assert.equal(articles.length,282);
  add(74,101,1,'A01',5000,250,true);
  const cx=await pool.getConnection();
  try{
    await cx.beginTransaction();
    try{
      await cx.query('INSERT INTO marcas (id,nombre) VALUES ?',[[[1641,'Motorola'],[1642,'Xiaomi'],[1643,'Apple']]]);
      await cx.query('INSERT INTO subcategorias (id,nombre,categoria_principal_id) VALUES ?',[
        [[silicone,'Protectores silicona',1],[plain,'Protectores lisos',1],[pattern,'Protectores diseño',1]]
      ]);
      await cx.query('INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES ?',
        [designs.map(([id,name,family])=>[item(id),'Protector Diseño '+id+' - '+name,family,0,1])]);
      await cx.query('INSERT INTO item_detalle (item_id,foto1_url) VALUES ?',
        [designs.map(([id])=>[item(id),'productos/'+item(id)+'/portada/silky'+id])]);
      await cx.query('INSERT INTO item_fichas (item_id,revision,actual) VALUES ?',
        [designs.map(([id,name])=>[item(id),1,JSON.stringify({descripcion:'Funda '+name+' de ensayo.',sinonimos:['carcasa','funda']})])]);
      await cx.query('INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado) VALUES ?',[articles]);
      await cx.query('INSERT INTO ensayo_stock (sku,fisico,comprometido) VALUES ?',[stock]);
      await cx.query('INSERT INTO ensayo_admisibles (sku) VALUES ?',[stock.map(([sku])=>[sku])]);
      await cx.query(`INSERT INTO carrito_invitado_ranking_arm
        (sku,desde,hasta,unidades,centavos,continuidad,dispersion,cobertura,verificado) VALUES ?`,[sales]);
      await cx.commit();
    }catch(err){await cx.rollback();throw err}
    const next=(Number(prior.version)+1)+'.0';
    const status=await publicar(cx,ficha(products,{version:next}),'lista-sintetica');
    assert.equal(status.estado,'activa',status.motivo);
  }finally{cx.release()}
  return {
    from:db.desde,through:db.hasta,
    counts:Object.fromEntries(designs.map(([id,,,n])=>[id,n])),
    top:[2,3,1,7,6].map(n=>code(74,n)),
    shared:[code(74,4),code(82,4)],soldOut:code(74,101)
  };
}

// Portadas de colores para el navegador aislado. La ruta nunca abre una conexión.
function foto(url){
  const number=Number(/\/portada\/silky(\d+)\.jpg$/.exec(url)?.[1]);
  const i=designs.findIndex(([id])=>id===number);
  if(i<0)return require('./rapido.cjs').foto(url);
  const tones=['#227e74','#6c95ac','#7e68bc','#c86871','#5274b3','#b97537','#a95a8f','#569eaa','#46766c','#776395'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140">
    <rect width="140" height="140" fill="#f5f8fc"/>
    <g transform="rotate(-9 70 70)">
    <rect x="35" y="9" width="70" height="122" rx="15" fill="${tones[i]}" stroke="#122035" stroke-width="1.6"/>
    <g fill="#122035" stroke="#fff" stroke-width="1.5"><circle cx="49" cy="23" r="7"/><circle cx="49" cy="40" r="7"/><circle cx="63" cy="31.5" r="7"/></g>
    <circle cx="70" cy="78" r="22" fill="none" stroke="white" stroke-width="2"/>
    <text x="70" y="84" fill="white" font-size="18" font-weight="bold" text-anchor="middle" font-family="Arial">${number}</text>
    </g></svg>`;
}

module.exports={seed,foto};
