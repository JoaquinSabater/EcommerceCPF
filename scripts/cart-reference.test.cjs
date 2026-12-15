const {test} = require('node:test');
const assert = require('node:assert/strict');
const {captureReference, destinationAfterLogin, referenceFor, forgetReference,
  legacyCart, localClient, reviewPath, verifiedClient, pilotAccount, linkedSnapshot,
  stillLinked} = require('../src/components/cartReference.ts');
const token = 'k'.repeat(43);
const store = initial => {
  const data = new Map(Object.entries(initial || {}));
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
};

test('La referencia sobrevive al ingreso solo en la misma pestaña', () => {
  const tab = store(), other = store();
  assert.equal(captureReference(tab, '#pedido=' + token), true);
  assert.equal(destinationAfterLogin(tab), reviewPath);
  assert.equal(destinationAfterLogin(other), '/public');
  assert.equal(referenceFor(tab, 'cliente:17'), token);
  assert.equal(destinationAfterLogin(tab), '/public');
  assert.equal(referenceFor(tab, 'cliente:17'), token);
  assert.equal(referenceFor(other, 'cliente:17'), null);
});
test('La cuenta siguiente no recibe la revisión al cambiar de usuario', () => {
  const tab = store();
  captureReference(tab, '#pedido=' + token);
  assert.equal(referenceFor(tab, 'cliente:17'), token);
  assert.equal(referenceFor(tab, 'cliente:19'), null);
  assert.equal(referenceFor(tab, 'cliente:17'), null);
});
test('Un enlace nuevo invalida el anterior y los formatos inválidos se descartan', () => {
  const tab = store();
  captureReference(tab, '#pedido=' + token);
  captureReference(tab, '#pedido=' + token.toUpperCase());
  assert.equal(referenceFor(tab, 'cliente:17'), token.toUpperCase());
  for (const suffix of [token + '=',token + '&otro=1',' ','',token.slice(1)]) {
    captureReference(tab, '#pedido=' + token);
    assert.equal(captureReference(tab, '#pedido=' + suffix), false);
    assert.equal(destinationAfterLogin(tab), '/public');
    assert.equal(referenceFor(tab, 'cliente:17'), null);
  }
  captureReference(tab, '#pedido=' + token);
  forgetReference(tab);
  assert.equal(destinationAfterLogin(tab), '/public');
});
test('La consulta y el prospecto no permiten cargar una selección', () => {
  const tab = store();
  captureReference(tab, '#pedido=' + token);
  assert.equal(referenceFor(tab, 'chatbot:17'), null);
  assert.equal(referenceFor(tab, 'prospecto:17'), null);
  const local = store({user: JSON.stringify({id:17})});
  assert.equal(localClient(local), 'cliente:17');
  for (const flag of ['chatbot_mode', 'prospecto_mode']) {
    local.setItem(flag, 'true');
    assert.equal(localClient(local), null);
    local.removeItem(flag);
  }
  for (const value of [null, 'invalid', '{}', '{"id":-3}']) {
    local.setItem('user', value);
    assert.equal(localClient(local), null);
  }
});
test('El carrito previo, corrupto o ilegible nunca se modifica durante la lectura', () => {
  const saved = '[{"codigo_interno":"MUESTRA","cantidad":1,"precio_venta":1}]';
  const local = store({ecommerce_cart:saved});
  assert.equal(legacyCart(local), 'occupied');
  assert.equal(local.getItem('ecommerce_cart'), saved);
  assert.equal(legacyCart(store()), 'empty');
  assert.equal(legacyCart(store({ecommerce_cart:'[]'})), 'empty');
  for (const value of ['{', '{}', '[null]', '[{"codigo_interno":"MUESTRA"}]']) {
    assert.equal(legacyCart(store({ecommerce_cart:value})), 'unknown');
  }
  assert.equal(legacyCart({getItem:()=>{throw Error()}}), 'unknown');
});
test('Al entrar otra cuenta piloto, el carrito previo sigue separado aunque esté dañado', () => {
  for (const saved of ['[{"codigo_interno":"MUESTRA","cantidad":1,"precio_venta":1}]', '{']) {
    const local = store({ecommerce_cart: saved, user: '{"id":17}', 'ecommerce_cart:wa:cliente:17':'[]'});
    assert.deepEqual(pilotAccount(local, 'cliente:17'), {scope:'cliente:17', legacy:true});
    local.setItem('user', '{"id":21}');
    assert.equal(pilotAccount(local, 'cliente:17'), null);
    assert.deepEqual(pilotAccount(local, 'cliente:21'), {scope:'cliente:21', legacy:true});
    assert.equal(local.getItem('ecommerce_cart'), saved);
    assert.equal(local.getItem('ecommerce_cart:wa:cliente:17'), '[]');
    assert.equal(local.getItem('ecommerce_cart:wa:cliente:21'), null);
  }
  const local = store({user:'{"id":17}'});
  assert.deepEqual(pilotAccount(local, 'cliente:17'), {scope:'cliente:17', legacy:false});
  local.setItem('prospecto_mode', 'true');
  assert.equal(pilotAccount(local, 'cliente:17'), null);
});

const linkedRow = (i = 1) => ({codigo_interno:'PRUEBA' + i, cartDraftId:'a'.repeat(64), cantidad:i});
const scope = 'cliente:17', key = 'ecommerce_cart:wa:' + scope;

test('No se ofrece descartar carritos comunes, mezclados, sin cuenta o de selecciones distintas', () => {
  const row = linkedRow(), ordinary = {cantidad:1, codigo_interno:'PRUEBA2'};
  for (const cart of [[], [ordinary], [row, ordinary], [null], [row, null],
    [row, {...linkedRow(2), cartDraftId:'b'.repeat(64)}], [{...row, cartDraftId:'incorrecto'}],
    [{...row, cantidad:0}], Array.from({length:21}, (_,i)=>linkedRow(i+1))]) {
    assert.equal(linkedSnapshot(scope, cart), null);
  }
  for (const who of [null,'', 'prospecto:17']) assert.equal(linkedSnapshot(who, [row]), null);
});

test('La selección propia de 20 SKU se puede descartar aun sin enlace después del reset', () => {
  const cart = Array.from({length:20}, (_,i)=>linkedRow(i+1));
  const local = store({user:'{"id":17}', [key]:JSON.stringify(cart), ecommerce_cart:'[{"otra":true}]'});
  const tab = store();
  captureReference(tab, '#pedido=' + token);
  referenceFor(tab, scope);
  forgetReference(tab);
  assert.equal(referenceFor(tab, scope), null);
  assert.equal(stillLinked(local, scope, linkedSnapshot(scope, cart), cart), true);
  assert.equal(local.getItem('ecommerce_cart'), '[{"otra":true}]');
});

test('Cancelar el descarte ante cambio de sesión o lectura incompleta', () => {
  const cart = [linkedRow()], snap = linkedSnapshot(scope, cart);
  const local = store({user:'{"id":17}', [key]:snap.encoded});
  for (const who of [null,'cliente:21']) assert.equal(stillLinked(local, who, snap, cart), false);
  local.setItem('user', '{"id":21}');
  assert.equal(stillLinked(local, scope, snap, cart), false);
  const unreadable = {getItem: k=>{if(k===key) throw Error();return k==='user'?'{"id":17}':null}};
  assert.equal(stillLinked(unreadable, scope, snap, cart), false);
});

test('Conservar la edición local o de otra pestaña entre ambos clics, incluso una nota', () => {
  const cart = [linkedRow()], snap = linkedSnapshot(scope, cart);
  const local = store({user:'{"id":17}', [key]:snap.encoded});
  assert.equal(stillLinked(local, scope, snap, [...cart]), false);
  const changed = JSON.stringify([{...cart[0], sugerencia:'otro color'}]);
  local.setItem(key, changed);
  assert.equal(stillLinked(local, scope, snap, cart), false);
  assert.equal(local.getItem(key), changed);
  local.setItem(key, snap.encoded);
  cart[0].cantidad++;
  assert.equal(stillLinked(local, scope, snap, cart), false);
});
test('La cuenta necesita validación en servidor y no puede cambiar durante la consulta', async (t) => {
  const local = store({user: JSON.stringify({id:17})});
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {value:{localStorage:local,location:{href:'https://prueba.invalid/'}}, configurable:true});
  t.after(()=> {if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;});
  const signal = new AbortController().signal;
  const fetchMock = t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'/api/carrito/sesion');
    assert.equal(opts.cache,'no-store');
    return Response.json({scope:'cliente:17'});
  });
  assert.equal(await verifiedClient(signal), 'cliente:17');
  window.location.href += '?token=modo_consulta';
  assert.equal(await verifiedClient(signal), null);
  assert.equal(fetchMock.mock.callCount(), 1);
  window.location.href = 'https://prueba.invalid/';
  fetchMock.mock.mockImplementation(async()=>Response.json({scope:'cliente:18'}));
  assert.equal(await verifiedClient(signal), null);
  fetchMock.mock.mockImplementation(async()=>new Response('',{status:404}));
  assert.equal(await verifiedClient(signal), null);
  fetchMock.mock.mockImplementation(async()=>{
    local.setItem('user', JSON.stringify({id:19}));
    return Response.json({scope:'cliente:17'});
  });
  assert.equal(await verifiedClient(signal), null);
});
