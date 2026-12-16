'use strict';
// 1.6.1 · Equivalencias sobre el mismo pedido web y el enlace verificado.
// Solo datos sintéticos. No se requieren cotizaciones ni servicios externos.
const assert=require('node:assert/strict');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const trace=text=>console.log('PASS · USD y ARS · '+text);

async function offline(pool){
  assert.equal(process.env.GUEST_ARS_V161,'1');
  assert.equal(process.env.NEXT_PUBLIC_GUEST_ARS_V161,'1');
  const [[srv]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert.match(srv.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  assert(['OFF','DISABLED'].includes(srv.eventos));
}

async function seed(pool){
  await offline(pool);
  await pool.query('CREATE TABLE cotizaciones (id INT PRIMARY KEY, tipo VARCHAR(30), fecha_creacion DATETIME, valor DECIMAL(12,2))');
  // La más reciente de electrónica no corresponde al catálogo de accesorios.
  await pool.query(`INSERT INTO cotizaciones (id,tipo,fecha_creacion,valor) VALUES
    (1,'general',UTC_TIMESTAMP() - INTERVAL 2 DAY,1200),
    (2,'general',UTC_TIMESTAMP() - INTERVAL 3 HOUR - INTERVAL 1 MINUTE,1500),
    (3,'electronica',UTC_TIMESTAMP(),1900)`);
}

const usd=cents=>'USD '+(cents/100).toFixed(2).replace('.',',');
const ars=(cents,rate=1500)=>{
  const value=cents*rate/100;
  return 'ARS '+value.toLocaleString('es-AR',{useGrouping:true,minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2});
};
const normalize=s=>s.trim().replace(/\s+/g,' ');

async function price(scope,cents,rate=1500){
  await scope.locator('[data-usd]').filter({hasText:usd(cents)}).first().waitFor();
  await scope.locator('[data-ars]').filter({hasText:ars(cents,rate)}).first().waitFor();
  assert((await scope.locator('[data-usd]').allTextContents()).map(normalize).includes(usd(cents)),usd(cents));
  assert((await scope.locator('[data-ars]').allTextContents()).map(normalize).includes(ars(cents,rate)),ars(cents,rate));
}

// Verificar código por código, sin depender del orden visual de unitario y subtotal.
async function lines(rows,context,rate=1500){
  await rows.first().locator('[data-ars]').first().waitFor({state:'attached'});
  const actual=await rows.evaluateAll(nodes=>nodes.map(el=>{
    const labels=key=>Array.from(el.querySelectorAll(key),e=>e.textContent.trim().replace(/\s+/g,' ')).sort();
    return {
      sku:el.dataset.quickSku||el.dataset.sku||el.querySelector('.desc b + small')?.textContent,
      usd:labels('[data-usd]'),ars:labels('[data-ars]')
    };
  }));
  const expected=finalItems.map(({sku,cantidad,unitCents})=>({
    sku,usd:[usd(unitCents),usd(unitCents*cantidad)].sort(),
    ars:[ars(unitCents,rate),ars(unitCents*cantidad,rate)].sort()
  }));
  actual.sort((a,b)=>a.sku.localeCompare(b.sku));
  assert.equal(actual.length,expected.length,'Tienda '+context+' · Cantidad de líneas');
  for(const [i,row] of actual.entries()){
    assert.deepEqual(row,expected[i],'Tienda '+context+' · '+expected[i].sku+' · '+row.usd+' / '+row.ars);
  }
}

async function revision(page,source){
  await price(page.locator('aside[aria-label="Resumen del pedido"]'),20500);
  await lines(page.locator('main li'),'Revisión '+source);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  trace(source+' · Revisión de 20 códigos y 83 unidades en ambas monedas. USD 205,00 / ARS 307.500.');
}

async function refresh({page,pool,origin,saved,capture}){
  await offline(pool);
  assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
  const button=page.getByRole('button',{name:'Actualizar cotización',exact:true});
  const url=origin+'/api/invitado/cotizacion';
  const before=await saved();
  assert.deepEqual(before,finalItems.map(({sku,cantidad})=>({sku,cantidad})));
  const controls=await page.evaluate(async url=>{
    const ask=async(suffix,method)=>(await fetch(url+suffix,{credentials:'omit',method,cache:'no-store'})).status;
    return [await ask('?tipo=electronica','GET'),await ask('','POST')];
  },url);
  assert.deepEqual(controls,[400,405]);
  async function update(value){
    const [res]=await pool.execute("UPDATE cotizaciones SET valor=? WHERE id=2 AND tipo='general'",[value]);
    assert.equal(res.affectedRows,1);
    const [r]=await Promise.all([page.waitForResponse(r=>r.url()===url&&r.request().method()==='GET'),button.click()]);
    assert.match(r.headers()['cache-control']||'',/no-store/);
    const body=await r.json();
    assert.equal(body.rateCents,value?value*100:null);
    if(value){
      assert.equal(r.status(),200);
      assert.deepEqual(Object.keys(body).sort(),['checkedAt','rateCents','recorded']);
      assert.match(body.recorded,/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
      assert(Number.isSafeInteger(body.checkedAt));
      await price(page.locator('.fixedCart'),20500,value);
      await lines(page.locator('[data-quick-sku]'),'Actualización de equivalentes',value);
    }else{
      await page.getByText('Equivalente en pesos no disponible',{exact:false}).first().waitFor();
      assert.equal(await page.locator('[data-ars]').count(),0,'No conservar equivalentes anteriores con cotización inválida');
      await page.locator('.fixedCart').filter({hasText:'USD 205,00'}).waitFor();
    }
    assert.deepEqual(await saved(),before);
  }
  await update(0);
  await page.evaluate(()=>window.scrollTo(0,0));
  await capture('22-sin-cotizacion');
  await update(1600);
  await update(1500.50);
  await update(1500);
  trace('Cambio inválido sin equivalentes, escritura y cambio de rubro rechazados. Actualización sin recargar a ARS 328.000, ARS 307.602,50 y ARS 307.500. Se mantuvieron los 20 códigos y USD 205.');
}

module.exports={seed,price,lines,revision,refresh};
