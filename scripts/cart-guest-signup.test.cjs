// Destino ficticio. Solo se analiza el enlace construido en memoria.
const test = require('node:test');
const assert = require('node:assert/strict');
const { guestSignupLink } = require('../src/lib/guestSignup.ts');

const phone = '12025550100';

test('Alta · solo desde el ingreso invitado y con destino comercial configurado', () => {
  assert.equal(guestSignupLink(false,phone),null);
  for (const empty of [undefined,null,'',false,0,[],{}]) assert.equal(guestSignupLink(true,empty),null);
});

test('Alta · rechaza prefijos, espacios, longitudes incorrectas y texto adicional sin intentar corregirlos', () => {
  for (const raw of ['1234567', '1'.repeat(16), '0'+phone, '+'+phone, phone+' ', phone+'\n',
    ' '+phone, phone+'#algo', phone+'?text=otro', 'https://wa.me/'+phone, '1202-555-0100',
    '１２０２５５５０１００', Number(phone)]) assert.equal(guestSignupLink(true,raw),null);
});

test('Alta · abre aparte sin referencia de origen y solo con un pedido genérico para revisar', () => {
  const link = guestSignupLink(true,phone);
  assert.equal(link.target,'_blank');
  assert.equal(link.rel,'noopener noreferrer');
  assert.equal(link.referrerPolicy,'no-referrer');
  const url = new URL(link.href);
  assert.equal(url.origin,'https://wa.me');
  assert.equal(url.pathname,'/'+phone);
  assert.equal(url.hash,'');
  assert.deepEqual([...url.searchParams],[['text','Hola, quisiera solicitar el alta para comprar por mayor. ¿Cómo puedo registrarme?']]);
});
