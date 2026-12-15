const test = require('node:test');
const a = require('node:assert/strict');
const { proposeExhibition: propose, approveExhibition: approve, visibleExhibition: show } =
  require('../src/lib/catalogExhibition.ts');

const sku = n => 'DEMO000' + n;
function fixture() {
  const nowMs = Date.parse('2026-12-15T02:59:00Z'); // 14 de diciembre, 23:59 ART
  const section = {family: 'funda', audience: 'guest'};
  const picks = [1, 2, 3, 4, 5].map(n => ({sku: sku(n), by: n < 4 ? 'units' : 'amount'}));
  const products = [1, 2, 3, 4, 5, 6].map(n =>
    ({sku: sku(n), family: 'funda', eligible: true, available: 10, step: n === 2 ? 10 : 1}));
  const state = {...section, version: 0, pinned: []};
  const arm = {...section, verified:true, catalogVersion:'C1', edition:'R1', picks,
    from:'2026-11-30', through:'2026-12-13', expiresMs: nowMs + 120000};
  const scope = {...section, products, arm, nowMs, catalogVersion:'C1', catalogExpiresMs:nowMs+120000};
  return {state, scope, products, arm};
}
const human = {actor:'human', permitted:true, action:'approve'};

test('Exhibición · respeta el orden 3+2 ya verificado por ARM y limita la vigencia a medianoche ART', () => {
  const {state, scope} = fixture();
  const p = propose(scope,state);
  a.equal(p.kind,'ranking');
  a.equal(p.expiresMs,Date.parse('2026-12-15T03:00:00Z'));
  a.deepEqual(p.slots,scope.arm.picks);
  const saved = approve(p,human,scope,state);
  a.deepEqual(show(saved,scope,{...state,version:1}),{kind:'ranking',skus:[1,2,3,4,5].map(sku)});
  a.equal(show(saved,{...scope,nowMs:p.expiresMs},{...state,version:1}),null);
  a.equal(state.version,0);
});

test('Exhibición · una fuente no verificada, desactualizada o de otro público detiene la propuesta', () => {
  const {scope,state,arm} = fixture();
  for (const change of [{verified:false},{from:'2026-12-01'},{through:'2026-12-14'},
    {catalogVersion:'C0'},{audience:'customer'},{family:'cable'},{expiresMs:scope.nowMs}]) {
    a.equal(propose({...scope,arm:{...arm,...change}},state),null);
  }
  a.equal(propose({...scope,catalogExpiresMs:scope.nowMs},state),null);
  a.equal(propose(scope,{...state,audience:'customer'}),null);
});

test('Exhibición · sin duplicados ni selección ampliada y con orden de criterios válido', () => {
  const {scope,state,arm,products} = fixture();
  const p = arm.picks;
  for (const picks of [[p[0],p[0]],[p[3]],p.concat({sku:sku(6),by:'amount'}),[]]) {
    a.equal(propose({...scope,arm:{...arm,picks}},state),null);
  }
  a.equal(propose({...scope,products:[...products,products[0]]},state),null);
  a.deepEqual(propose({...scope,arm:{...arm,picks:p.slice(0,2)}},state).slots,[...p.slice(0,2),null,null,null]);
});

test('Exhibición · excluye agotados, lotes incompletos, otras familias y referencias sin validar', () => {
  const {scope,state,products} = fixture();
  products[0].available=0; products[1].available=9; products[2].eligible=false; products[3].family='cable';
  a.deepEqual(propose(scope,state).slots,[scope.arm.picks[4],null,null,null,null]);
  products[4].available=0;
  a.equal(propose(scope,state),null);
});

test('Exhibición · las posiciones humanas son editoriales y no se duplican ni se reemplazan sin aviso', () => {
  const {scope,state,products} = fixture();
  state.pinned=[{position:3,sku:sku(6)},{position:2,sku:sku(4)}];
  const p = propose(scope,state);
  a.equal(p.kind,'editorial');
  a.deepEqual(p.slots.map(x=>x.sku),[1,4,6,2,3].map(sku));
  for(const extra of [{position:6,sku:sku(3)},{position:2,sku:sku(3)},{position:4,sku:sku(6)}])
    a.equal(propose(scope,{...state,pinned:[...state.pinned,extra]}),null);
  const saved = approve(p,human,scope,state);
  products[5].available=0;
  a.equal(propose(scope,state),null);
  a.deepEqual(show(saved,scope,{...state,version:1}).skus,[sku(1),sku(4),null,sku(2),sku(3)]);
});

test('Exhibición · solo una aprobación humana habilitada y vigente permite construir una versión nueva', () => {
  const {scope,state} = fixture();
  const p = propose(scope,state);
  for (const change of [{actor:'agent'},{permitted:false},{action:'reject'}])
    a.equal(approve(p,{...human,...change},scope,state),null);
  a.equal(approve(p,human,{...scope,nowMs:p.expiresMs},state),null);
  a.equal(approve(p,human,scope,{...state,version:1}),null);
  a.equal(approve(p,human,{...scope,arm:{...scope.arm,edition:'R2'}},state),null);
  a.equal(approve({...p,slots:[...p.slots].reverse()},human,scope,state),null);
  scope.products[0].eligible=false;
  a.equal(approve(p,human,scope,state),null);
});

test('Exhibición · revertir exige nueva aprobación y conserva versión y existencias actuales', () => {
  const {scope,state} = fixture();
  const first = approve(propose(scope,state),human,scope,state);
  const next = {...state,version:2};
  const current = {...scope,catalogVersion:'C2',arm:{...scope.arm,edition:'R2',catalogVersion:'C2'}};
  a.equal(show(first,current,next),null);
  const p=propose(current,next,first);
  a.equal(p.restoreFrom,1);
  a.equal(approve(p,human,current,next),null);
  const third=approve(p,human,current,next,first);
  a.equal(third.version,3);
  a.equal(third.catalogVersion,'C2');
  a.equal(third.armEdition,'R2');
  a.equal(propose(current,{...next,pinned:[{position:1,sku:sku(6)}]},first),null);
  current.products[2].available=0;
  a.equal(propose(current,next,first),null);
  a.equal(approve(p,human,current,next,first),null);
  a.equal(first.version,1);
});
