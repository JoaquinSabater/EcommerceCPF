'use strict';
// Comparación A/B local. Mide el procesamiento en Node, sin MySQL, navegador ni red.
const banco=require('./banco.cjs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const n=1617,concurrencia=8;
const {db,sku,data,searchGuestPage}=banco(n);
const consultas=['','protector de cámara','lente A57','protector A57s','A1','Samsung A2',sku(1617),'protector de lente'];
const buscar=(i)=>searchGuestPage(db,{q:consultas[i%consultas.length],seleccion:[sku(i+1)]},true);
async function corrida(reuse){
  data.env.GUEST_CATALOG_V154=reuse?'1':'0';
  for(let i=0;i<consultas.length;i++)await buscar(i);
  const marks=[],hash=createHash('sha256'),start=performance.now();
  const base=data.reads;
  for(let i=0;i<100;i+=concurrencia){
    const lote=await Promise.all(Array.from({length:Math.min(100-i,concurrencia)},async(_,j)=>{
      const t=performance.now();
      const result=await buscar(i+j);
      marks.push(performance.now()-t);
      assert.equal(result.picks[0].sku,sku(i+j+1));
      return result;
    }));
    hash.update(JSON.stringify(lote));
  }
  const duration=performance.now()-start;
  assert.equal(data.reads-base,100);
  marks.sort((a,b)=>a-b);
  return {indice:reuse,ms:Math.round(duration),p50_ms:Math.round(marks[49]),
    p95_ms:Math.round(marks[94]),huella:hash.digest('hex')};
}
(async()=>{
  const off=await corrida(false),on=await corrida(true),second=await corrida(true),last=await corrida(false);
  for(const test of [on,second,last])assert.equal(test.huella,off.huella);
  console.log('1.617 SKU y fichas sintéticas. 100 consultas por corrida, hasta ocho en paralelo en Node. Sin MySQL, navegador ni red.');
  console.log(JSON.stringify({corridas:[off,on,second,last]}));
  console.log('PASS · Resultados idénticos por edición, selección, precio, portada y contenido. Cada búsqueda cotejó su catálogo.');
})().catch(e=>{console.error(e);process.exitCode=1});
