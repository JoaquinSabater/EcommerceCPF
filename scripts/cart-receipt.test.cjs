// Pruebas aisladas del acuse. La transacción real se contrasta aparte con MySQL.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createDraftReceipt, DraftConflict} = require('../src/lib/cartCheckout.ts');

const digest = 'b'.repeat(64);
const who = 'cliente:37';
const lines = () => [
  {codigo_interno:'MUESTRA1', cantidad:4, precio:0.29, sugerencia:'  Caja cerrada '},
  {codigo_interno:'MUESTRA2', cantidad:2, precio:4},
];
const denied = operation => assert.rejects(operation, DraftConflict);

function fixture() {
  const f = {issued:true, queries:[], row:null,
    account:{enabled:true,role:'cliente',subject:who},
    config:{allowCheckout:true,allowed:new Set([37,38])}};
  const createCartReader = () => ({loadAccount:async()=>f.account});
  f.receipt = (submitted=lines(), id=37, ref=digest) =>
    createDraftReceipt(f.config,id,ref,submitted,createCartReader);
  f.cx = {
    async execute(sql,args) {
      f.queries.push(sql);
      assert.equal(args[0],digest);
      if(sql.includes('FROM carrito_wa_huellas')) {
        assert.match(sql,/FOR UPDATE$/);
        return [f.issued ? [{present:1}] : []];
      }
      if (sql.includes('FROM carrito_wa_acuses')) return [f.row ? [f.row] : []];
      assert.match(sql,/^INSERT INTO carrito_wa_acuses/);
      assert.equal(f.row,null);
      if(f.failedInsert) return [{affectedRows:0}];
      f.row={recipient:args[1],lines_digest:args[2],pedido_id:args[3]};
      return [{affectedRows:1}];
    }
  };
  f.create=async()=>{
    const r=f.receipt();
    assert.equal(await r.find(f.cx),null);
    await r.save(f.cx,101,lines());
    assert.equal(r.repeated,false);
  };
  return f;
}

test('Una respuesta perdida devuelve el pedido confirmado y no inserta otro acuse',async()=>{
  const f=fixture();
  await f.create();
  assert.equal(f.row.recipient,who);
  assert.match(f.row.lines_digest,/^[a-f0-9]{64}$/);
  assert(!JSON.stringify(f.row).includes('Caja'));
  const retry=f.receipt();
  assert.equal(await retry.find(f.cx),101);
  assert.equal(retry.repeated,true);
  assert.equal(f.queries.filter(q=>q.startsWith('INSERT')).length,1);
  await denied(retry.save(f.cx,102,lines()));
});

test('Reordenar líneas o actualizar etiquetas no modifica el pedido confirmado',async()=>{
  const f=fixture();await f.create();
  const edited=lines();
  edited[0].sugerencia='Caja cerrada';edited[0].modelo='Nombre visible';
  edited[1].sugerencia='';
  assert.equal(await f.receipt(edited.reverse()).find(f.cx),101);
});

test('Rechaza cambios de cantidades, precio, artículo, sugerencia o surtido',async()=>{
  const f=fixture();await f.create();
  for(const change of [
    rows=>rows[0].cantidad++,rows=>rows[1].precio=3,rows=>rows[0].codigo_interno='MUESTRA3',
    rows=>rows[0].sugerencia='Caja abierta',rows=>rows.pop()
  ]) {
    const edited=lines();change(edited);
    await denied(f.receipt(edited).find(f.cx));
  }
  assert.equal(f.row.pedido_id,101);
});

test('El acuse permanece privado al cambiar de cuenta o perder habilitación',async()=>{
  const f=fixture();await f.create();
  await denied(f.receipt(lines(),38).find(f.cx));
  for(const account of [null,{...f.account,role:'prospecto'},{...f.account,enabled:false},
    {...f.account,subject:'cliente:38'}]) {
    f.account=account;await denied(f.receipt().find(f.cx));
  }
  f.config.allowCheckout=false;
  assert.throws(()=>f.receipt(),DraftConflict);
});

test('Sólo se puede guardar con el mismo bloqueo y las mismas líneas revalidadas',async()=>{
  const f=fixture(), r=f.receipt(), changed=lines();
  changed[0].cantidad++;
  await denied(r.save(f.cx,101,lines()));
  assert.equal(await r.find(f.cx),null);
  await denied(r.save({...f.cx},101,lines()));
  await denied(r.save(f.cx,101,changed));
  await denied(r.save(f.cx,0,lines()));
  assert.equal(f.row,null);
  f.failedInsert=true;
  await denied(r.save(f.cx,101,lines()));
});

test('Una referencia sin emisión, falsa o una confirmación inválida no pueden recuperar pedidos',async()=>{
  const f=fixture();f.issued=false;
  await denied(f.receipt().find(f.cx));
  assert.equal(f.queries.length,1);
  assert.throws(()=>f.receipt(lines(),37,'incorrecta'),DraftConflict);
  for(const change of [
    rows=>rows[0]=rows[1],rows=>rows[0].precio='0.29',rows=>rows[0].precio=0.291,
    rows=>rows[0].cantidad=-1,rows=>rows[0].cantidad=0.1,rows=>rows[0].sugerencia={},
    rows=>rows.splice(0), rows=>rows.push(null)
  ]){
    const invalid=lines();change(invalid);
    assert.throws(()=>f.receipt(invalid),DraftConflict);
  }
});
