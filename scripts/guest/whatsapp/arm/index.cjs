'use strict';
// Sólo para el simulador. Estas dos selecciones se obtuvieron del ARM 1.25.1
// con datos ficticios y cotejo de cada precio, cantidad y subtotal de los dos PDF.
const bridge = require('./bridge.cjs');
const fixture = require('./selecciones.json');
const titleBySku = new Map(fixture.finalItems.map(x=>[x.sku,x.title]));
const items = xs => xs.map(({sku,cantidad,unitCents})=>({sku,cantidad,unitCents}));
const initialItems=items(fixture.initialItems),finalItems=items(fixture.finalItems);
function issue({items=finalItems,...args}) {
  return bridge.issue({...args,items:items.map(x=>({title:titleBySku.get(x.sku),...x}))});
}
module.exports={...bridge,initialItems,finalItems,issue};
