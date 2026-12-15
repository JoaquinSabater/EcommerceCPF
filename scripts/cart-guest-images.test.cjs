'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {guestImages} = require('../src/lib/guestImages.ts');

// Rutas ficticias. Comparar cadenas sin consultar el servicio de imágenes.
const cloud = 'https://res.cloudinary.com/dpltz52z9/image/upload/';
const id = '9090909090';
const row = {item_id: id};
const gallery = 'productos/' + id + '/galeria/';
const separate = 'productos/' + id + '/portada/muestra';
const [one, two, three, four] = [1, 2, 3, 4].map(n => gallery + 'ejemplo_' + n);
const all = {photo:one, photo2:two, photo3:three, photo4:four};
const href = (key,width) => cloud + 'f_jpg,q_auto,c_limit,w_' + width + '/' + key + '.jpg';
function check(fixture, expected) {
  const input = Object.freeze({...row, ...fixture});
  assert.deepEqual(guestImages(input), {
    image: expected.length ? href(expected[0],480) : null,
    images: expected.map(key => href(key,1600))
  });
}

test('Galería de invitado · cero a cuatro fotos, miniatura de la primera y alta resolución por separado', () => {
  for (let n=0; n<=4; n++) {
    check(Object.fromEntries(Object.entries(all).slice(0,n)), [one,two,three,four].slice(0,n));
  }
  check({cover:separate}, [separate]);
  check({...all,cover:separate}, [separate,one,two,three,four]);
});

test('Galería de invitado · la portada numérica apunta al campo original, aun con huecos o duplicados', () => {
  for (const cover of [2,'2','foto2',' FOTO2_URL ','2_url']) {
    check({...all,cover}, [two,one,three,four]);
    check({photo:null,photo2:two,photo3:three,photo4:two,cover}, [two,three]);
  }
  check({item_id:Number(id),photo:null,photo2:two,photo3:two,photo4:four,cover:'foto4_url'}, [four,two]);
  check({photo:one,photo2:null,photo3:three,cover:'foto2_url'}, [one,three]);
  for (const cover of ['foto0_url','foto5_url','foto2_url.1','2e0',false,{},null]) check({...all,cover}, [one,two,three,four]);
});

test('Galería de invitado · distintas representaciones de una foto conservan un único ID y la portada correcta', () => {
  check({...all,cover:three}, [three,one,two,four]);
  check({cover:'/'+three+'.webp',photo:cloud+'v1234567890/'+three+'.jpg',photo2:one+'.png',
    photo3:href(three,480),photo4:href(one,1600)}, [three,one]);
  check({cover:cloud+'v42/'+four+'.jpeg',photo:two,photo2:cloud+four+'.avif',photo3:' /'+two+' '}, [four,two]);
  check({cover:'foto2_url',photo:one,photo2:cloud+'f_jpg,q_auto,c_limit,w_480/v32/'+two+'.jpg'}, [two,one]);
});

test('Galería de invitado · se excluyen imágenes ajenas, no válidas y promocionales sin perder las aptas', () => {
  const other = one.replace(id,'9090909091');
  const bad = [undefined, null, false, 1, {}, [], '', '  ', other, cloud+other, 'https://ejemplo.invalid/'+one,
    'https://res.cloudinary.com/otro/image/upload/'+one, cloud+'e_efecto/'+one, cloud+one+'?extra',
    '//'+one, one+'#dato', one+'.svg', one+'.jpg.jpg', one+'\n', gallery+'abc', gallery+'x'.repeat(101),
    gallery+'promo_prueba', gallery+'diseño', gallery+'negro_OFF_1', gallery+'sub-dolar', gallery+'imagen_precio',
    gallery+'MENOS_DE_1', gallery+'rebaja', gallery+'bonificacion', gallery+'prueba_descuento', gallery+'oferta'];
  for (const value of bad) {
    check({cover:value,photo:value}, []);
    check({cover:'foto2_url',photo2:value,photo4:four}, [four]);
  }
  for (const item_id of [0,null,'',id+'0','0'+id,{},[id]]) check({...all,item_id,cover:separate}, []);
});
