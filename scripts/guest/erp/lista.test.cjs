'use strict';
// 1.4.0-rc.4 · 15/12/2026 · Tecnología · Datos exclusivamente de ensayo.
const {createHash} = require('node:crypto');
const hash = s => createHash('sha256').update(s).digest('hex');
const familias = ['Cables +','Popsockets +','Gadgets','Vidrios','Silicona','MagSafe','Diseño','Transparentes','Lisas','Flip Wallet'];

// Misma interfaz de productos que scripts/guest/precios.cjs. Completar las diez
// familias no crea artículos en la tienda, solo referencias en la lista ficticia.
function ficha(products = [], cambios = {}) {
  const items = products.slice();
  let n = 0;
  while (items.length < familias.length) {
    const sku = 'ENSAYOLISTA' + (++n);
    if (!items.some(p => p.sku === sku)) items.push({sku, unit_cents: 100, step: 1});
  }
  const filasJson = JSON.stringify(items.map((p, i) => ({
    articulo: 'Artículo de ensayo', centavos: Number(p.unit_cents), familia: familias[i % 10],
    marca: null, minimo: Number(p.step), modelo: null, sku: p.sku
  })));
  return {
    archivo: 'lista-sintetica', estado: 'activa', version: '11.0', fecha: '2026-12-14',
    etag: '"ensayo,1"', mod: '2026-12-14T12:30:00Z', sha256: hash('ensayo' + filasJson),
    shaFilas: hash(filasJson), filasJson, comprobada: Date.now(), cantidad: items.length,
    control: hash('control de ensayo'), motivo: 'verificada', ...cambios
  };
}
module.exports = {ficha};

if (require.main === module) {
  const {test} = require('node:test');
  const assert = require('node:assert/strict');
  const {publicar} = require('./lista.cjs');
  const archivo = 'lista-sintetica';

  // Simula exclusivamente el adaptador de conexión. La integración usa MySQL real aparte.
  function conexion(db = {base:'cpf_carrito_ensayo', sin_red:1}) {
    let tx;
    return {
      row:{archivo:null, version:null, comprobada:null, estado:'retenida', retenida_en:null}, eventos:[],
      async beginTransaction() {this.eventos.push('tx'); tx = {...this.row};},
      async commit() {this.eventos.push('commit'); this.row = tx; tx = null;},
      async rollback() {this.eventos.push('rollback'); tx = null;},
      async execute(sql, params) {
        if (sql.startsWith('SELECT DATABASE()')) return [[db]];
        assert(tx);
        if (sql.endsWith('WHERE id=1 FOR UPDATE')) {
          this.eventos.push('lock');
          return [[{...tx}]];
        }
        assert(sql.startsWith('UPDATE carrito_invitado_publicacion SET ') && sql.endsWith(' WHERE id=1'));
        assert.equal(this.eventos.at(-1), 'lock');
        this.eventos.push('update');
        if (params.length === 8) {
          const [archivo, version, comprobada, cantidad, shaFilas, filasJson, vence, venceEn] = params;
          tx = {estado:'activa', retenida_en:null, archivo, version, comprobada, cantidad, shaFilas, filasJson, vence, venceEn};
        } else {
          assert(sql.includes("estado='retenida', filasJson=NULL"));
          tx = {...tx, estado:'retenida', filasJson:null, retenida_en:params[0]};
        }
        return [{affectedRows:1}];
      }
    };
  }

  const csv = fila => '\uFEFF' + Object.keys(fila).join(',') + '\r\n' +
    Object.values(fila).map(x => '"' + String(x).replace(/"/g, '""') + '"').join(',') + '\r\n';
  const cambiar = fn => {
    const f = ficha();
    const filas = JSON.parse(f.filasJson);
    fn(filas);
    const filasJson = JSON.stringify(filas);
    return {...f, filasJson, cantidad:filas.length, shaFilas:hash(filasJson)};
  };

  test('JSON, elemento n8n, arreglo único y CSV conservan bytes, comprobación y vencimientos', async () => {
    const f = ficha([], {comprobada:Date.now() - 30000, vence:Date.now()+90000, venceEn:Date.now()+70000});
    for (const input of [f, [f], {json:f}, JSON.stringify([{json:f}]), JSON.stringify(f), csv(f)]) {
      const cx = conexion();
      assert.equal((await publicar(cx,input,archivo)).estado, 'activa');
      assert.deepEqual(cx.eventos,['tx','lock','update','commit']);
      for (const key of Object.keys(cx.row)) assert.equal(cx.row[key],f[key] ?? null);
    }
  });

  test('solo conexiones offline y bases de ensayo', async () => {
    for (const db of [{base:'real',sin_red:1},{base:'cpf_carrito_ensayo',sin_red:0},{base:'prueba_abc',sin_red:1}]) {
      const cx = conexion(db);
      await assert.rejects(publicar(cx,ficha(),archivo),/aislado/);
      assert.deepEqual(cx.eventos, []);
    }
  });

  const invalida = {
    'sin fila':() => [],
    'más de una':() => [ficha(),ficha()],
    'envoltorio ambiguo':() => ({json:ficha(), estado:'bloqueada'}),
    'CSV repetido':() => csv(ficha()) + csv(ficha()),
    'CSV truncado':() => csv(ficha()).slice(0,-5),
    'sin cabecera CSV':() => csv(ficha()).split('\r\n')[1],
    'JSON inválido':() => '{',
    'error en n8n':() => ({json:ficha(),error:true}),
    'identificador distinto':() => ficha([],{id:2}),
    'control inválido':() => ficha([],{control:'arranque'}),
    'archivo distinto':() => ficha([],{archivo:'otra'}),
    'bloqueada':() => ficha([],{estado:'bloqueada'}),
    'versión previa al corte':() => ficha([],{version:'10.0'}),
    'comprobación futura':() => ficha([],{comprobada:Date.now()+10000}),
    'dos horas completas':() => ficha([],{comprobada:Date.now()-7200000}),
    'vence caducado':() => ficha([],{vence:Date.now()}),
    'venceEn caducado':() => ficha([],{vence:Date.now()+30000,venceEn:Date.now()}),
    'modificación imposible':() => ficha([],{mod:'2026-11-31T10:00:00Z'}),
    'fecha inválida':() => ficha([],{fecha:'2026-12-31'}),
    'sin etiqueta':() => ficha([],{etag:''}),
    'cantidad incorrecta':() => ficha([],{cantidad:3}),
    'huella incorrecta':() => ficha([],{shaFilas:'0'.repeat(64)}),
    'SKU repetido':() => cambiar(r => {r[0].sku = r[1].sku;}),
    'precio fraccionario':() => cambiar(r => {r[0].centavos = 1.2;}),
    'mínimo no admitido':() => cambiar(r => {r[0].minimo = 2;}),
    'familia ausente':() => cambiar(r => {r.pop();}),
    'rótulo comercial':() => cambiar(r => {r[0].articulo = 'Oferta';}),
    'dato ajeno al contrato':() => cambiar(r => {r[0].extra = 1;})
  };
  for (const [nombre, input] of Object.entries(invalida)) {
    test('suspende la publicación anterior ante ' + nombre, async () => {
      const cx = conexion(), previa = ficha([],{comprobada:Date.now()-20000});
      assert.equal((await publicar(cx,previa,archivo)).estado,'activa');
      const resultado = await publicar(cx,input(),archivo);
      assert.equal(resultado.estado,'retenida');
      assert.equal(cx.eventos.at(-1),'commit');
      assert.equal(cx.row.estado,'retenida');
      assert.equal(cx.row.filasJson,null);
      assert.equal(cx.row.version,previa.version);
      assert.equal((await publicar(cx,previa,archivo)).estado,'retenida');
    });
  }

  test('un bloqueo inicial descarta verificaciones anteriores o simultáneas', async t => {
    const cx = conexion();
    let ahora = Date.now();
    t.mock.method(Date, 'now', () => ahora);
    const f = ficha();
    assert.equal((await publicar(cx,{...f,estado:'bloqueada'},archivo)).estado,'retenida');
    assert.equal((await publicar(cx,f,archivo)).motivo,'RETENIDA');
    ahora++;
    assert.equal((await publicar(cx,ficha(),archivo)).estado,'activa');
    assert.equal(cx.row.retenida_en,null);
  });

  test('repetir la misma fila no extiende la vigencia. Reactivación solo con verificación posterior', async t => {
    let ahora = Date.now();
    t.mock.method(Date, 'now', () => ahora);
    const cx = conexion(), f = ficha([],{comprobada:Date.now()-30000});
    await publicar(cx,f,archivo);
    const antes = {...cx.row};
    assert.equal((await publicar(cx,f,archivo)).estado,'activa');
    assert.deepEqual(cx.row,antes);
    assert.equal((await publicar(cx,{...f,estado:'bloqueada'},archivo)).estado,'retenida');
    assert.equal((await publicar(cx,f,archivo)).estado,'retenida');
    ahora++;
    assert.equal((await publicar(cx,{...f,comprobada:ahora},archivo)).estado,'activa');
  });

  test('no permite retrocesos ni cambio de huella sin cambiar versión', async t => {
    let ahora = Date.now();
    t.mock.method(Date, 'now', () => ahora);
    const cx = conexion(), f = ficha([],{version:'12.0',comprobada:Date.now()-20000});
    await publicar(cx,f,archivo);
    assert.equal((await publicar(cx,{...f,version:'13.0',comprobada:f.comprobada-1},archivo)).motivo,'RETROCESO');
    ahora++;
    assert.equal((await publicar(cx,ficha(),archivo)).motivo,'RETROCESO');
    ahora++;
    const otra = cambiar(r => {r[0].centavos++;});
    assert.equal((await publicar(cx,{...otra,version:'12.0'},archivo)).motivo,'CONFLICTO');
    ahora++;
    assert.equal((await publicar(cx,{...otra,version:'13.0',comprobada:ahora},archivo)).estado,'activa');
  });

  test('no expone el detalle de un error de almacenamiento', async () => {
    const cx = conexion(), base = cx.execute.bind(cx);
    cx.execute = (sql, params) => {
      if (sql.startsWith('UPDATE')) throw Error('SQL interno');
      return base(sql,params);
    };
    await assert.rejects(publicar(cx,ficha(),archivo),/^Error: No se pudo confirmar/);
    assert.equal(cx.eventos.at(-1),'rollback');
  });
}
