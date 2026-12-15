const test = require('node:test');
const assert = require('node:assert/strict');
const {parseAccess, currentVisit, sameVisit, startVisit, clearVisit} = require('../src/components/visitSession.ts');

function store(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
    snapshot: () => Object.fromEntries(data)
  };
}

const account = {
  user: '{"id":9}',
  ecommerce_cart: '[{"cantidad":3}]',
  'ecommerce_cart:wa:cliente:9': '[{"cantidad":4}]',
  'ecommerce_cart:wa:cliente:12': '[{"cantidad":6}]',
  cartItems: 'resumen ajeno',
  preference: 'visible'
};
const a = 'a'.repeat(32), b = 'b'.repeat(32);
const guest = id => ({success: true, prospecto: {id}, isChatbot: id === 0});
function enter(storage, id = 51, session = a) {
  const events = [];
  startVisit(storage, {set cookie(value) {events.push(value);}}, parseAccess(guest(id)), 'visita-de-prueba', session);
  return events;
}
test('Un ingreso válido cierra solo la cuenta y conserva las selecciones y preferencias', () => {
  const storage = store(account);
  assert.equal(currentVisit(storage), null);
  assert.deepEqual(enter(storage), ['auth_user=; path=/; Max-Age=0','auth_token=; path=/; Max-Age=0']);
  assert.equal(storage.getItem('user'), null);
  for (const [key, value] of Object.entries(account)) if (key !== 'user') assert.equal(storage.getItem(key), value);
  const active = currentVisit(storage);
  assert.equal(active.prospecto.id, 51);
  assert.equal(active.isChatbot, false);
  assert.equal(active.cartKey.includes('visita-de-prueba'), false);
});
test('Un mismo prospecto recupera su selección y cada otro tiene una diferente', () => {
  const storage = store();
  enter(storage, 12);
  const first = currentVisit(storage);
  enter(storage, 13, b);
  assert.notEqual(currentVisit(storage).cartKey, first.cartKey);
  assert.equal(sameVisit(first, storage), false);
  enter(storage, 12, b);
  assert.equal(currentVisit(storage).cartKey, first.cartKey);
  assert.equal(sameVisit(first, storage), false);
});
test('El modo consulta con identificador cero se separa en cada acceso nuevo', () => {
  const storage = store();
  enter(storage, 0);
  const first = currentVisit(storage);
  assert.equal(first.isChatbot, true);
  assert.equal(sameVisit(first, storage), true);
  enter(storage, 0, b);
  assert.notEqual(first.cartKey, currentVisit(storage).cartKey);
  assert.equal(sameVisit(first, storage), false);
});
test('Respuestas incompletas, modos incompatibles y destinos no previstos quedan fuera', () => {
  for (const value of [null, false, {}, {success:false},guest(-1),guest(1.5),guest('11'),
    {...guest(0),isChatbot:false}, {...guest(51),isChatbot:true}, {...guest(1),redirectTo:'/admin'},
    {...guest(0),redirectTo:'//ejemplo.invalid'}]) assert.equal(parseAccess(value), null);
  assert.equal(parseAccess({...guest(0),redirectTo:'/public/sub-dolar-club'}).redirectTo, '/public/sub-dolar-club');
});
test('Una visita incompleta no puede seleccionar el carrito genérico', () => {
  for (const [key,value] of [['user', '{}'],['prospecto_data','{'],['chatbot_mode','true'],
    ['prospecto_session','xyz'],['prospecto_token','']]) {
    const storage = store();
    enter(storage);
    storage.setItem(key, value);
    assert.equal(currentVisit(storage), 'blocked');
    assert.equal(sameVisit(null, storage), false);
  }
});
test('La salida de una visita invalida la pestaña y mantiene intactos los carritos de clientes', () => {
  const storage = store(account);
  enter(storage);
  const initial = currentVisit(storage);
  clearVisit(storage);
  assert.equal(sameVisit(initial, storage), false);
  assert.equal(currentVisit(storage), null);
  const {user, ...expected} = account;
  assert.deepEqual(storage.snapshot(), expected);
});
test('Si no hay espacio al guardar la nueva visita, se conserva la sesión anterior', () => {
  for (const previous of ['account','visit']) {
    const storage = store(account);
    if (previous === 'visit') enter(storage, 51);
    const before = storage.snapshot();
    const write = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === 'prospecto_session' && value === b) throw Error('sin espacio');
      write(key, value);
    };
    assert.throws(() => enter(storage, 52, b), /sin espacio/);
    assert.deepEqual(storage.snapshot(), before);
  }
});
