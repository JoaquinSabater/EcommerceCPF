'use strict';
// 1.0 · 14/12/2026 · Dirección / Tecnología. Ensayo con datos exclusivamente ficticios.
const a=require('node:assert/strict');
module.exports=async(pool,load)=>{
  const {createCartReader}=load('src/lib/cartStore.ts');
  const {crearPedidoPreliminar,getMarcasConStock,getArticulosPorSubcategoria,getAllItems}=load('@/data/data');
  a.equal(load('data/mysql').db,pool);
  a.equal(load('@/lib/cartStore').createCartReader,createCartReader);
  const {getGuestCatalog}=load('@/lib/guestCatalog');
  await require("./lista.cjs")(pool);
  const publico=await getGuestCatalog(pool,undefined,false);
  a.deepEqual(publico.products.map(x=>x.sku),['TEST0001','TEST0002','TEST0003','TEST0004']);
  a(publico.products.every(x=>x.image&&x.category&&x.brand&&!('cents' in x)));
  a.equal(publico.next,null);
  const conPrecio=await getGuestCatalog(pool,'TEST0001',true);
  a.deepEqual(conPrecio.products.map(x=>x.cents),[95,200,100]);
  a.equal(conPrecio.products.at(-1).step,10);
  const lector=createCartReader(pool),cuenta=await lector.loadAccount(37);
  a.equal(cuenta.subject,'cliente:37');
  a.equal((await lector.loadAccount(38)).subject,'cliente:38');
  for(const n of [39,40])a.equal(await lector.loadAccount(n),null);
  a.deepEqual((await pool.query("SELECT cliente_id FROM remitos WHERE tipo_remito='normal' AND estado='entregado'"))[0].map(x=>x.cliente_id),[38]);
  a.deepEqual((await pool.query('SELECT cliente_id FROM clientes_auth ORDER BY cliente_id'))[0].map(x=>x.cliente_id),[37,38]);
  const datos=await lector.loadCatalog(cuenta,['TEST0002','TEST0001','TEST0003','TEST0004']);
  a.deepEqual(datos.map(x=>x.precio_venta),[0.95,0.75,2,1]);
  a(datos.every(x=>x.stock_real===500&&x.catalogPhoto));a.equal(datos[3].de_a_10,1);
  for(let n=5;n<=8;n++)await a.rejects(lector.loadCatalog(cuenta,['TEST000'+n]),/Selección no disponible/);
  a.equal((await getMarcasConStock(5)).length,2);a.equal((await getAllItems()).length,8);
  a.equal((await getArticulosPorSubcategoria(1))[0].marca_nombre,'Marca Uno');
  console.log('OK · Titulares, historial, marcas, catálogo, stock disponible y exclusiones');
  const tablas=['pedido_preliminar','pedido_preliminar_detalle','pedido_preliminar_detalle_sugerencias'];
  async function conteos(){return Promise.all(tablas.map(async t=>(await pool.query('SELECT COUNT(*) AS n FROM '+t))[0][0].n))}
  a.deepEqual(await conteos(),[0,0,0]);
  const pedido=[{codigo_interno:'TEST0001',precio:0.75,cantidad:200,sugerencia:'Prueba'},{codigo_interno:'TEST0002',precio:0.95,cantidad:100}];
  await a.rejects(crearPedidoPreliminar(37,[...pedido,{codigo_interno:'NOEXISTE',precio:1,cantidad:1}]),/no encontrado/);
  a.deepEqual(await conteos(),[0,0,0]);
  const id=await crearPedidoPreliminar(37,[],undefined,async cx=>{
    const actual=await createCartReader(cx).loadCatalog(cuenta,pedido.map(l=>l.codigo_interno));
    a.deepEqual(actual.map(x=>x.precio_venta),pedido.map(l=>l.precio));return pedido;
  });
  a(id>0);a.deepEqual(await conteos(),[1,2,1]);
  const [[s]]=await pool.query('SELECT SUM(cantidad_solicitada*precio_unitario) AS total FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=?',[id]);
  a.equal(Number(s.total),245);
  console.log('OK · Reversión sin residuos y pedido válido de prueba por USD 245');
};
