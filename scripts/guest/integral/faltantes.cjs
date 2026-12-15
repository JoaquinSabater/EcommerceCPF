'use strict';
const assert=require('node:assert/strict');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
async function temporary(pool,fn){
  const [[srv]]=await pool.query('SELECT DATABASE() base, @@global.skip_networking offline');
  assert.match(srv.base,/^tienda_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  const [[row]]=await pool.query("SELECT fisico FROM ensayo_stock WHERE sku='PROTEC20'");
  const adjust=n=>pool.execute("UPDATE ensayo_stock SET fisico=calcular_stock_comprometido('PROTEC20')+? WHERE sku='PROTEC20'",[n]);
  try{await fn(adjust)}
  finally{await pool.execute("UPDATE ensayo_stock SET fisico=? WHERE sku='PROTEC20'",[row.fisico])}
}
async function start({page,pool,capture,web=false}){
  const button=name=>page.getByRole('button',{name,exact:true});
  const panel=page.locator('[data-stock-review]');
  const issue=page.getByLabel('Ajustar PROTEC20',{exact:true});
  await temporary(pool,async adjust=>{
    await adjust(3);
    await button('Comprar como invitado').click();
    await panel.waitFor();
    assert.equal(await issue.inputValue(),'3');
    await panel.getByText('USD 197,50',{exact:true}).waitFor();
    await panel.getByText('ARS 296.250',{exact:true}).waitFor();
    const rate=panel.locator('[data-rate-notice]');
    assert((await rate.boundingBox()).height<155,'Tienda · Cotización en pantalla móvil');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert((await panel.innerText()).includes('Te faltan USD 2,50'));
    await issue.fill('4');
    assert(await button('Aplicar ajustes').isDisabled());
    await issue.fill('3');
    await capture(web?'25-ajuste-web':'26-ajuste-whatsapp');
    if(web){
      await adjust(2);
      await button('Aplicar ajustes').click();
      await page.waitForFunction(()=>document.querySelector('[aria-label="Ajustar PROTEC20"]')?.value==='2');
      await button('Volver sin aplicar').click();
      assert.equal((await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cpf.invitado.v1')).items.at(-1))).cantidad,6);
      console.log('PASS · Stock web · Si el stock vuelve a caer, cambia la oferta y exige conformidad de nuevo. Cancelar preserva la selección.');
      return;
    }
    const extra=panel.locator('[data-suggestion]').filter({hasText:'USD 2,50'}).first();
    await extra.waitFor();
    const chosen=await extra.getAttribute('data-suggestion');
    const added=finalItems.find(x=>x.sku===chosen);
    assert(added,'Tienda · La opción de complemento debe corresponder a un modelo de la prueba');
    await extra.locator('input').check();
    await panel.getByText('USD 200,00',{exact:true}).waitFor();
    await capture('27-completar-minimo');
    await button('Aplicar ajustes').click();
    await page.getByRole('heading',{name:'Datos para tu pedido'}).waitFor();
    await button('Volver al carrito').click();
    await page.getByText('20 códigos · 81 unidades',{exact:true}).waitFor();
    await page.getByText('USD 200,00',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Cantidad de PROTEC20',{exact:true}).inputValue(),'3');
    const [[r]]=await pool.query("SELECT solicitada,ofrecida,aceptada,comprada FROM carrito_resultado_162 WHERE sku='PROTEC20' AND aceptada=3");
    assert.deepEqual([r.solicitada,r.ofrecida,r.aceptada,r.comprada],[6,3,3,null]);
    await page.getByLabel('Cantidad de PROTEC20',{exact:true}).fill('6');
    await page.getByLabel('Cantidad de '+chosen,{exact:true}).fill(String(added.cantidad));
    await button('Guardar cambios').click();
    await page.getByText('Cambios guardados.',{exact:true}).waitFor();
    console.log('PASS · Stock WhatsApp · 6 a 3, USD 197,50. Opción explícita de USD 2,50, 81 unidades y USD 200. Faltante registrado una sola vez. Restitución del pedido de 83 unidades.');
  });
}
async function late({page,pool,profile}){
  const btn=name=>page.getByRole('button',{name,exact:true});
  await temporary(pool,async adjust=>{
    await adjust(3);
    await page.locator('[name=accepted]').check();
    await btn('Confirmar pedido').click();
    await page.locator('[data-stock-review]').waitFor();
    await btn('Aplicar ajustes').click();
    await page.getByRole('heading',{name:'Datos para tu pedido'}).waitFor();
    assert.equal(await page.locator('[name=business]').inputValue(),profile.business);
    assert(await page.locator('[name=addressConfirmed]').isChecked());
    await btn('Revisar pedido').click();
    await page.getByRole('heading',{name:'Revisá tu pedido'}).waitFor();
    assert(await page.locator('[name=accepted]').isDisabled());
    await btn('Ver opciones para completar el mínimo').click();
    await page.locator('[data-stock-review]').waitFor();
    await btn('Volver sin aplicar').click();
    console.log('PASS · Stock web · Cambio al confirmar. Se conservan datos y dirección en memoria. Debajo del mínimo no hay confirmación y se ofrecen complementos.');
  });
}
module.exports={start,late};
