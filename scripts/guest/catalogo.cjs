'use strict';
// Contrato local del catálogo. No importa el pool real, ni usa un .env o la red.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { compileFunction } = require('node:vm');
const { createRequire } = require('node:module');
const shop = path.resolve(__dirname, '../..');
const ts = createRequire(path.join(shop, 'package.json'))('typescript');

const env = {GUEST_LIST_FILE_ID:'lista-sintetica'};
const calls = [];
let ref=null;
const fixture=require('./precios.cjs');
let data = [], poolImports = 0;
const db = {
  async execute(sql, args) {
    if(sql.includes('@@global.skip_networking')) return [[{base:'cpf_carrito_ensayo',sin_red:1}]];
    if(sql.includes('carrito_invitado_lista_arm')){
      return [ref || [fixture(data instanceof Error||!data.length?[product(1)]:Array.from(new Map(data.map(p=>[p.sku,{...p,unit_cents:75,step:p.step===10?10:1}])).values()))]];
    }
    calls.push({ sql, args });
    if (data instanceof Error) throw data;
    return [data.filter(row => row.sku > args[0]).slice(0, 101)];
  },
};
function load(file) {
  const source = fs.readFileSync(path.join(shop, 'src', file), 'utf8');
  const out = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  compileFunction(out.outputText, ['exports', 'require', 'process'], { filename: file })(exports, name => {
    if(name==='node:crypto')return require(name);
    if(name==='./guestImages')return load('lib/guestImages.ts');
    if (name === '@/lib/guestCatalog') return lib;
    if (name === '@/data/mysql') {
      poolImports++;
      return { db };
    }
    throw Error('Import no permitido en el ensayo');
  }, { env });
  return exports;
}
const lib = load('lib/guestCatalog.ts');
const { GET } = load('app/api/invitado/productos/route.ts');
async function check(query, status) {
  const response = await GET(new Request('https://tienda.invalid/api/invitado/productos' + query));
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.has('set-cookie'), false);
  const body = await response.json();
  assert.doesNotMatch(JSON.stringify(body), /PRIVADO|stock_real|unit_cents|item_id|precio_venta|ubicacion/);
  return body;
}
function product(i) {
  return {
    sku: 'TEST' + String(i).padStart(4, '0'), title: 'Funda  de prueba', brand: 'Marca',
    model: 'Prueba', category: 'Fundas', step: i % 2 === 0 ? 10 : 1, item_id: 41,
    cover: 'productos/41/portada/test_a', photo: null, unit_cents: '75',
    stock_real: 43, ubicacion: 'PRIVADO', extra: 'PRIVADO',
  };
}

(async () => {
  for (const [server, browser] of [['0', '0'], ['1', '0'], ['0', '1'], ['true', '1']]) {
    env.GUEST_CART_ENABLED = server;
    env.NEXT_PUBLIC_GUEST_CART = browser;
    await check('', 404);
  }
  env.GUEST_CART_ENABLED = env.NEXT_PUBLIC_GUEST_CART = '1';
  for (const q of ['?after=', '?after=ABC', '?after=test001', '?after=TEST0001&after=TEST0002',
    '?after=TEST0001%27', '?after=TEST0001%0A', '?after=' + 'A'.repeat(31), '?prices=1', '?cliente=23']) {
    await check(q, 400);
  }
  await assert.rejects(lib.getGuestCatalog(db, 'BAD', true), /Cursor/);
  assert.equal(poolImports, 0);
  assert.equal(calls.length, 0);

  data = Array.from({ length: 201 }, (_, n) => product(n + 1));
  const first = await check('', 200);
  assert.equal(first.products.length, 100);
  assert.equal(first.next, 'TEST0100');
  assert.deepEqual(first.products[0], {
    sku: 'TEST0001', title: 'Funda de prueba', brand: 'Marca', model: 'Prueba',
    category: 'Fundas', description: 'Funda de prueba Marca Prueba', step: 1,
    image: 'https://res.cloudinary.com/dpltz52z9/image/upload/f_jpg,q_auto,c_limit,w_480/productos/41/portada/test_a.jpg',
  });
  assert.equal(first.products[1].step, 10);
  assert.deepEqual(calls[0].args, ['']);
  const sql = calls[0].sql;
  assert.match(sql, /AS unit_cents/);
  assert.doesNotMatch(sql, /clientes|promociones|a\.stock_actual|SELECT\s+\*/i);
  for (const test of [/JOIN categorias_principales cp ON cp\.id = s\.categoria_principal_id AND cp\.id = 1/,
    /JOIN marcas m ON m\.id = a\.marca_id/, /i\.id > 0 AND m\.id > 0 AND s\.id > 0/, /i\.disponible = 1/, /contenido_especial/, /a\.es_pesificado = 0/,
    /a\.ubicacion <> 'SIN STOCK'/, /a\.precio_venta > 0/, /ROUND\(a\.precio_venta, 2\)/,
    /calcular_stock_fisico/, /calcular_stock_comprometido/, />= CASE WHEN i\.de_a_10 = 1 THEN 10 ELSE 1 END/,
    /a\.codigo_interno > \?/, /ORDER BY a\.codigo_interno ASC LIMIT 101/]) assert.match(sql, test);
  const second = await check('?after=' + first.next, 200);
  assert.deepEqual(calls[1].args, ['TEST0100']);
  assert.equal(second.next, 'TEST0200');
  const last = await check('?after=' + second.next, 200);
  assert.equal(last.next, null);
  assert.deepEqual([...first.products, ...second.products, ...last.products].map(p => p.sku), data.map(r => r.sku));
  assert.deepEqual(await check('?after=TEST0201', 200), { products: [], next: null });
  data = data.slice(0, 100);
  assert.equal((await check('', 200)).next, null);
  env.GUEST_SHOW_PRICES = 'true';
  assert.equal('cents' in (await check('', 200)).products[0], false);

  env.GUEST_SHOW_PRICES = '1';
  data = ['https://externo.invalid/PRIVADO', 'productos/11/portada/PRIVADO',
    'productos/41/galeria/../PRIVADO', 'productos/41/portada/promo_2026',
    'productos/41/galeria/PRIVADO?x', null].map((cover, i) => ({ ...product(i), cover }));
  data.push({ ...product(6), cover: null, photo: 'productos/41/galeria/imagen' });
  const priced = await check('', 200);
  assert.match(calls.at(-1).sql, /ROUND\(a\.precio_venta \* 100\) AS unit_cents/);
  assert.equal(priced.products.length, 7);
  assert.ok(priced.products.every(p => p.cents === 75));
  assert.ok(priced.products.slice(0, 6).every(p => p.image === null));
  assert.match(priced.products[6].image, /productos\/41\/galeria\/imagen\.jpg$/);

  data = [{ unit_cents: 0 }, { unit_cents: '1.2' }, { model: '' }, { brand: null }, { brand: '   ' }, { brand:'<b>' }, { title: '<script>' }, { step: 2 }]
    .map((overrides, i) => ({ ...product(i), ...overrides }));
  assert.deepEqual(await check('', 200), { products: [], next: null });
  data = [product(1), product(1)];
  await check('', 503);
  data=[product(1)];
  const base=fixture(data);
  delete env.GUEST_LIST_FILE_ID;
  await check('',503);
  env.GUEST_LIST_FILE_ID='lista-sintetica';
  for (const bad of [[],[base,base],[{...base,estado:'bloqueada'}],[{...base,comprobada:Date.now()-7200001}],
    [{...base,shaFilas:'0'.repeat(64)}],[{...base,archivo:'otra'}],[fixture([...data,...data])]]){
    ref=bad;await check('',503);
  }
  for(const alt of [{...data[0],unit_cents:99},{...data[0],sku:'TEST9999'},{...data[0],step:10}]){
    ref=[fixture([alt])];assert.equal((await check('',200)).products.length,0);
  }
  ref=null;
  data = Error('SQL PRIVADO');
  await check('', 503);
  console.log('OK · Catálogo invitado, controles de publicación, consulta, paginado, datos mínimos, fotos, precios y errores.');
})().catch(error => { console.error(error); process.exitCode = 1; });
