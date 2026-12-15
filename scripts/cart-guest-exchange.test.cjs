'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {arsCents,readExchange,validExchange}=require('../src/lib/guestExchange.ts');

const now=Date.parse('2026-12-15T18:22:00Z');
const row={valor:'1234.5700',recorded:'2026-12-11 12:00:00',consulted:'2026-12-15 18:22:00'};
const rate={rateCents:123457,recorded:row.recorded,checkedAt:now};
const db=(...rows)=>({execute:async()=>[rows]});

test('Una sola lectura de la última cotización general, sin redondear a pesos enteros',async t=>{
  t.mock.method(Date,'now',()=>now);
  const queries=[];
  const result=await readExchange({execute:async sql=>{
    queries.push(sql);
    return [[{...row,extra:'campo de ensayo excluido'}]];
  }});
  assert.deepEqual(result,rate);
  assert.equal(queries.length,1);
  assert.match(queries[0],/c\.tipo='general'/);
  assert.match(queries[0],/MAX\(t\.fecha_creacion\).*t\.tipo='general'/);
  assert.match(queries[0],/UTC_TIMESTAMP\(\)/);
  assert.match(queries[0],/LIMIT 2$/);
});

test('Acepta enteros, decimales y ceros de escala, pero nunca trunca una tercera cifra efectiva',async t=>{
  t.mock.method(Date,'now',()=>now);
  for(const [valor,cents] of [[1234,123400],['1234.0',123400],['1234.5',123450],
    [1234.57,123457],['1234.0100',123401],['9999999.99',999999999]]){
    assert.deepEqual(await readExchange(db({...row,valor})),{...rate,rateCents:cents});
  }
  for(const valor of [undefined,null,0,-4,'0.00','',true,[],{},NaN,Infinity,'1234.5710',1234.005,
    '1234,57','1.234,57','1e3','1234.57 ARS',' 1234','10000000.00']){
    assert.equal(await readExchange(db({...row,valor})),null);
  }
});

test('Sin lectura única y válida se omite el equivalente y no se inventa una cotización',async t=>{
  t.mock.method(Date,'now',()=>now);
  for(const connection of [db(),db(row,row),db(row,{...row,valor:999}),db({...row,consulted:undefined}),
    db({...row,consulted:'2026-12-15 18:17:00'}),db({...row,recorded:'2026-02-30 00:00:00'}),
    {execute:async()=>{throw Error('Error del simulador')}}]){
    assert.equal(await readExchange(connection),null);
  }
});

test('La lectura vence a los cinco minutos aunque el cambio siga siendo el mismo',()=>{
  assert(validExchange(rate,now+299999));
  assert(!validExchange(rate,now+300000));
  assert(validExchange(rate,now-5000));
  assert(!validExchange(rate,now-5001));
  assert(validExchange({...rate,recorded:'2026-12-15 18:22:05'},now));
  assert(!validExchange({...rate,recorded:'2026-12-15 18:22:06'},now));
  assert(validExchange({...rate,recorded:'2026-12-01 00:00:00'},now));
  assert(!validExchange({...rate,recorded:'2026-11-30 23:59:59'},now));
});

test('Sello y valores validados también al recibir la respuesta en el navegador',()=>{
  for(const value of [null,undefined,1,[],{},...['123457',true,null,0,-1,0.1,Infinity,1e9].map(rateCents=>({...rate,rateCents})),
    ...[null,NaN,Infinity,String(now),now+0.5].map(checkedAt=>({...rate,checkedAt})),
    ...[null,{},'2026-12-15','2026-12-14 24:00:00','2026-12-14T23:00:00Z'].map(recorded=>({...rate,recorded}))]){
    assert(!validExchange(value,now));
  }
  assert(!validExchange({...rate,recorded:'2027-02-29 12:00:00',checkedAt:Date.parse('2027-03-02')},Date.parse('2027-03-02')));
  assert(!validExchange(rate,NaN));
});

test('Redondea al centavo por importe USD, incluidos unidad, pack, mínimo y total',()=>{
  assert.equal(arsCents(1,149),1);
  assert.equal(arsCents(1,150),2);
  assert.equal(arsCents(250,rate.rateCents),308643);
  assert.equal(arsCents(4*250,rate.rateCents),1234570);
  assert.equal(arsCents(10*250,rate.rateCents),3086425);
  assert.equal(arsCents(20000,rate.rateCents),24691400);
  assert.equal(arsCents(20500,rate.rateCents),25308685);
  assert.equal(arsCents(0,rate.rateCents),0);
});

test('Rechaza fracciones de centavo, importes negativos y desbordes',()=>{
  for(const v of [null,-10,1.5,Infinity,NaN,'250',Number.MAX_SAFE_INTEGER+1]){
    assert.equal(arsCents(v,rate.rateCents),null);
    assert.equal(arsCents(250,v),null);
  }
  assert.equal(arsCents(1,0),null);
  const limit=Math.floor((Number.MAX_SAFE_INTEGER-50)/rate.rateCents);
  assert.equal(arsCents(limit,rate.rateCents),Number((BigInt(limit)*BigInt(rate.rateCents)+50n)/100n));
  assert.equal(arsCents(limit+1,rate.rateCents),null);
});
