'use strict';
// Componentes del carrito sin navegador ni red. Ejecutar sólo los efectos de montaje
// y los botones de cada paso. El catálogo, la sesión y las respuestas son de ensayo.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const ts=require('typescript');
const {finalItems}=require('./guest/whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const cart={cartId:'a'.repeat(32),items,until:Date.now()+3600000};
const key='cpf.invitado.v1';
const ref='f'.repeat(64);
const draft={account:true,signup:false,version:9,revision:2,items:finalItems};
const quote={lines:finalItems.map(row=>({...row,cents:row.unitCents,subtotal:row.unitCents*row.cantidad})),
  totalCents:20500,minimumCents:20000,proof:'prueba',expires:Date.now()+600000,canConfirm:true};
const ack={orderId:168,recovered:true};
const offline={status:503,code:'ERP_UNAVAILABLE'},pending={status:503,code:'ERP_PENDING'};
const used={status:409,code:'USED'};
const changedPrice={status:409,code:'DIFFERENCES',differences:[{sku:items[0].sku,kind:'price',unitCents:215}]};
const updated={...quote,lines:[{...quote.lines[0],cents:215,subtotal:1075},...quote.lines.slice(1)],totalCents:20575};
const store=()=>new Map([[key,JSON.stringify(cart)]]);
const compiled=new Map();
const env={NEXT_PUBLIC_GUEST_ERP_V168:'1'};
const replica={...env,NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1'};
const idle=()=>new Promise(resolve=>setImmediate(resolve));
const jsx=(type,props)=>({type,props});
const visit=element=>Array.isArray(element)?element.flatMap(visit):
  element?.props?[element,...visit(element.props.children)]:[element];
const display=element=>visit(element).filter(x=>typeof x==='string'||typeof x==='number').join('');

async function screen(channel,replies,storage=store(),config=env,search='',active=true){
  const wa=channel==='wa',calls=[],state=[],effects=[];
  let index=0,tree,accountChange;
  const session={enabled:config.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1',active,ready:true,
    button:()=>null,expire(){session.active=false},enter(){}};
  const hooks={
    useState(initial){
      const i=index++;
      if(!(i in state))state[i]=typeof initial==='function'?initial():initial;
      return [state[i],value=>state[i]=typeof value==='function'?value(state[i]):value];
    },
    useRef:initial=>hooks.useState({current:initial})[0],useMemo:fn=>fn(),useEffect:fn=>effects.push(fn)
  };
  const modules={
    'react/jsx-runtime':{jsx,jsxs:jsx},react:hooks,
    GuestAccount:{useGuestAccount:(_enabled,change)=>{accountChange=change;return session}},
    pendingRequest:{bridgeRecovery:()=>({kind:'none'})},DesignBrowser:{clearChoice:{}},
    useGuestResults:{useGuestResults:()=>({load:'loaded',options:[],rows:[],groups:[],
      all:quote.lines.map(row=>({...row,step:1}))})}
  };
  const resolve=name=>modules[name]??modules[name.split('/').pop()]??{default:{}};
  const browser={addEventListener(){},removeEventListener(){},scrollTo(){},matchMedia:()=>browser};
  const location={hash:wa?'#'+ref:'',search};
  const sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const fetch=async(url,init)=>{
    calls.push({url,...JSON.parse(init.body)});
    const reply=replies.shift();
    if(reply instanceof Error)throw reply;
    return Response.json(reply,{status:reply.status??200});
  };
  function load(name){
    if(!compiled.has(name)){
      const src=require.resolve('../src/app/invitado/'+name);
      const output=ts.transpileModule(readFileSync(src,'utf8'),{compilerOptions:{
        jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
      compiled.set(name,compileFunction(output.outputText,
        ['require','exports','process','fetch','window','sessionStorage','location','FormData'],{filename:src}));
    }
    const out={};
    class FormDataStub{
      constructor(form){this.form=form}
      get(field){return this.form[field]}
    }
    compiled.get(name)(resolve,out,{env:config},fetch,browser,sessionStorage,location,FormDataStub);
    return out;
  }
  modules.accountRecovery168=load('accountRecovery168.ts');
  const component=load(wa?'seleccion/Selection.tsx':'GuestShop.tsx').default;
  function render(){index=0;effects.length=0;tree=component({smart:true,compare:true})}
  render();for(const mount of effects)mount();await idle();render();
  const button=label=>visit(tree).find(el=>el?.type==='button'&&(display(el)===label||el.props['aria-label']===label));
  return {calls,button,text:()=>display(tree),props:()=>visit(tree).map(el=>el?.props).filter(Boolean),
    async signIn(){session.active=true;accountChange(true,true);await idle();render()},
    async verify(code){
      const form=visit(tree).find(el=>el?.type==='form'&&display(el).includes('Verificar código'));
      assert(form);
      const currentTarget={code,reset(){this.code=''}};
      form.props.onSubmit({preventDefault(){},currentTarget});
      assert.equal(currentTarget.code,'');
      await idle();render();
    },
    async click(label){
    const node=button(label);
    assert(node&&!node.props.disabled,'Falta botón habilitado '+label);
    await node.props.onClick();await idle();render();
  }};
}

test('Web · 20 códigos, caída antes del cierre, confirmación perdida y recarga sin reenviar',async()=>{
  const saved=store();
  const page=await screen('web',[offline,quote,new Error('respuesta perdida')],saved);
  await page.click('Revisar para confirmar');
  assert.match(page.text(),/Conservamos tu selección/);
  assert(!page.button('Confirmar pedido'));
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  assert(!page.button('Vaciar carrito')&&!page.button('Confirmar pedido'));
  assert.deepEqual(JSON.parse(saved.get(key)),cart);
  assert.equal(saved.get(key+'.pending'),cart.cartId);
  const back=await screen('web',[pending,offline,{...quote,lines:quote.lines.slice(1)},ack],saved);
  for(let i=0;i<4;i++){
    assert(!back.button('Confirmar pedido')&&!back.button('Vaciar carrito'));
    assert.equal(saved.get(key+'.pending'),cart.cartId);
    await back.click('Verificar envío anterior');
  }
  assert.match(back.text(),/Pedido recibido · Nº 168/);
  assert(!saved.has(key+'.pending'));
  const calls=[...page.calls,...back.calls];
  assert.deepEqual(calls.map(c=>c.url.split('/').pop()),['revisar','revisar','confirmar','revisar','revisar','revisar','revisar']);
  assert(calls.every(c=>c.cartId===cart.cartId));
  for(const c of calls)assert.deepEqual(c.items,items);
  assert(back.calls.every(c=>!('proof' in c)&&!('expires' in c)));
});

test('Web · el estado pendiente sólo se libera con una revisión íntegra o un rechazo definido',async()=>{
  const saved=store(),page=await screen('web',[quote,pending,quote,{status:409,code:'STOCK'}],saved);
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  await page.click('Verificar envío anterior');
  assert(!saved.has(key+'.pending'));assert.equal(page.calls.length,3);
  await page.click('Confirmar pedido');
  assert.match(page.text(),/Cambió la disponibilidad/);
  assert(!saved.has(key+'.pending'));assert.deepEqual(JSON.parse(saved.get(key)),cart);
  assert(page.button('Revisar para confirmar'));
});

test('Web · al vencer la selección pendiente se deriva a verificación sin iniciar otro carrito',async()=>{
  const saved=store();
  saved.set(key+'.pending',cart.cartId);saved.set(key,JSON.stringify({...cart,until:1}));
  const page=await screen('web',[],saved);
  assert.match(page.text(),/envío sin verificar/);
  assert(!page.button('Revisar para confirmar'));assert.equal(page.calls.length,0);
  assert(!saved.has(key));assert.equal(saved.get(key+'.pending'),cart.cartId);
});

test('Web · rechazo de cuenta durante la comprobación no libera el envío. Cambio definitivo sí',async()=>{
  const saved=store();
  saved.set(key+'.pending',cart.cartId);
  const page=await screen('web',[{status:403,code:'ACCOUNT'},{status:409,code:'CHANGED'}],saved);
  await page.click('Verificar envío anterior');
  assert.equal(saved.get(key+'.pending'),cart.cartId);assert(!page.button('Vaciar carrito'));
  await page.click('Verificar envío anterior');
  assert(!saved.has(key+'.pending'));assert(page.button('Revisar para confirmar'));
  assert.deepEqual(JSON.parse(saved.get(key)),cart);
});

test('Web · al diferir el catálogo, se muestra el nuevo importe y se recalcula sin repetir la comparación',async()=>{
  const page=await screen('web',[changedPrice,updated]);
  await page.click('Revisar para confirmar');
  assert(page.props().some(p=>p.cents===215&&p.prefix==='Nuevo precio por unidad '));
  assert(!page.button('Confirmar pedido'));
  await page.click('Revisar precios actualizados');
  assert(page.button('Confirmar pedido'));assert(page.props().some(p=>p.cents===20575));
  assert.equal(page.calls[0].previousCents[0],200);
  assert(!('previousCents' in page.calls[1]));
  assert(page.calls.every(c=>c.cartId===cart.cartId&&c.url==='/api/invitado/revisar'));
});

test('WhatsApp · se conserva el enlace original y open recupera el acuse incluso tras recargar',async()=>{
  const saved=new Map();
  const page=await screen('wa',[draft,offline,quote,pending,offline],saved);
  await page.click('Revisar pedido');
  assert.match(page.text(),/Conservamos tu selección/);assert.match(page.text(),/83 unidades/);
  await page.click('Revisar pedido');await page.click('Confirmar pedido');
  await page.click('Comprobar mi pedido');assert(!page.button('Revisar pedido'));
  const back=await screen('wa',[pending,ack],saved);
  assert(!back.button('Revisar pedido'));await back.click('Comprobar mi pedido');
  assert.match(back.text(),/Pedido recibido · Nº 168/);
  const calls=[...page.calls,...back.calls];
  assert.deepEqual(calls.map(c=>c.action),['open','review','review','confirm','open','open','open']);
  assert(calls.every(c=>c.ref===ref&&c.url==='/api/invitado/seleccion'));
  assert.equal(saved.size,0);
});

test('WhatsApp · una respuesta incoherente o sin confirmar no habilita reenvío',async()=>{
  const invalid={...quote,lines:[...quote.lines.slice(1),quote.lines[1]]};
  const page=await screen('wa',[draft,invalid,quote,new Error('sin respuesta'),draft]);
  await page.click('Revisar pedido');assert(!page.button('Confirmar pedido'));
  await page.click('Revisar pedido');await page.click('Confirmar pedido');
  assert(!page.button('Revisar pedido'));await page.click('Comprobar mi pedido');
  assert(page.button('Revisar pedido'));assert(!page.button('Confirmar pedido'));
  assert.deepEqual(page.calls.map(c=>c.action),['open','review','review','confirm','open']);
});

test('WhatsApp · aceptación por código y nueva revisión si el precio vuelve a cambiar',async()=>{
  const saved={...draft,version:10};
  const final={...draft,version:11,items:[{...finalItems[0],unitCents:215},...finalItems.slice(1)]};
  const page=await screen('wa',[draft,changedPrice,{status:409,code:'CHANGED'},saved,changedPrice,final,updated]);
  await page.click('Revisar pedido');await page.click('Aceptar precio de '+items[0].sku);
  await page.click('Guardar cambios');
  assert.match(page.text(),/volvió a cambiar/);await page.click('Guardar cambios');
  await page.click('Revisar pedido');await page.click('Aceptar precio de '+items[0].sku);
  await page.click('Guardar cambios');await page.click('Revisar pedido');
  assert(page.button('Confirmar pedido'));assert.equal(page.calls.at(-1).version,11);
  assert.deepEqual(page.calls.filter(x=>x.action==='save').map(x=>x.items[0].unitCents),[215,undefined,215]);
  assert(page.calls.every(x=>x.ref===ref&&x.action!=='confirm'));
});

test('Web · referencia usada sin número de pedido mantiene el bloqueo al verificar y pide consultar por WhatsApp',async()=>{
  const saved=store(),page=await screen('web',[quote,used,used],saved);
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  assert.match(page.text(),/referencia ya se usó.*Consultanos por WhatsApp/);
  await page.click('Verificar envío anterior');
  assert.match(page.text(),/referencia ya se usó.*Consultanos por WhatsApp/);
  assert(!page.button('Confirmar pedido')&&!page.button('Vaciar carrito'));
  assert.equal(saved.get(key+'.pending'),cart.cartId);
  assert.deepEqual(page.calls.map(c=>c.url.split('/').pop()),['revisar','confirmar','revisar']);
  assert(page.calls.every(c=>c.cartId===cart.cartId));
});

test('WhatsApp · open mantiene el bloqueo y pide asistencia si la referencia ya está usada sin acuse',async()=>{
  const page=await screen('wa',[draft,quote,pending,used]);
  await page.click('Revisar pedido');await page.click('Confirmar pedido');await page.click('Comprobar mi pedido');
  assert.match(page.text(),/referencia ya se usó.*Consultanos por WhatsApp/);
  assert(!page.button('Confirmar pedido')&&!page.button('Revisar pedido'));
  assert.deepEqual(page.calls.map(c=>c.action),['open','review','confirm','open']);
  assert(page.calls.every(c=>c.ref===ref));
  const back=await screen('wa',[used]);
  assert.match(back.text(),/referencia ya se usó.*Consultanos por WhatsApp/);
  assert(back.button('Comprobar mi pedido')&&!back.button('Revisar pedido'));
});

test('Sin activar el conector se conserva el circuito web anterior',async()=>{
  const page=await screen('web',[quote,new Error('sin respuesta')],store(),{});
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  assert(page.button('Comprobar envío'));
});

test('Réplica web · aceptación en un solo clic, pérdida de respuesta y recuperación manual del mismo carrito',async()=>{
  const saved=store(),page=await screen('web',[quote,new Error('sin respuesta')],saved,replica);
  await page.click('Revisar para confirmar');
  assert.equal(page.calls.length,1);assert(!('accepted' in page.calls[0]));
  await Promise.all([page.click('Confirmar pedido'),page.click('Confirmar pedido')]);
  assert.equal(page.calls.length,2);
  assert.deepEqual(page.calls.at(-1),{url:'/api/invitado/confirmar',cartId:cart.cartId,items,
    proof:quote.proof,expires:quote.expires,accepted:true});
  assert.equal(saved.get(key+'.pending'),cart.cartId);
  const back=await screen('web',[{status:401},quote,{status:409,code:'CHANGED'},{orderId:168},ack],saved,replica,'?revisar=1');
  assert.equal(back.calls.length,0);
  await back.click('Verificar envío anterior');await back.signIn();
  assert.equal(back.calls.length,1);
  for(let i=0;i<4;i++){
    assert(!back.button('Confirmar pedido')&&!back.button('Vaciar carrito'));
    assert.equal(saved.get(key+'.pending'),cart.cartId);
    await back.click('Verificar envío anterior');
  }
  for(const call of back.calls)assert.deepEqual(call,{url:'/api/invitado/revisar',cartId:cart.cartId,items,action:'recover'});
  assert.match(back.text(),/Pedido recibido · Nº 168/);
  assert(!saved.has(key+'.pending'));
});

test('Réplica web · pendiente descubierto al revisar, sin autorización implícita al recuperar',async()=>{
  const saved=store(),page=await screen('web',[pending,quote,ack],saved,replica);
  await page.click('Revisar para confirmar');
  for(let i=0;i<2;i++){
    assert.equal(saved.get(key+'.pending'),cart.cartId);
    assert(!page.button('Confirmar pedido'));await page.click('Verificar envío anterior');
  }
  assert(page.calls.every(call=>!('accepted' in call)&&!('proof' in call)&&call.url.endsWith('/revisar')));
  assert.match(page.text(),/Pedido recibido · Nº 168/);
});

test('Réplica web · rechazo por precio, vencimiento y stock sin perder la selección original',async()=>{
  const saved=store(),page=await screen('web',[quote,changedPrice,{...quote,expires:1},updated,{status:409,code:'STOCK'}],saved,replica);
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  assert(!saved.has(key+'.pending'));assert(page.props().some(p=>p.cents===215&&p.prefix==='Nuevo precio por unidad '));
  await page.click('Revisar precios actualizados');
  assert.match(page.text(),/revisión venció/);assert(!page.button('Confirmar pedido'));
  await page.click('Revisar para confirmar');await page.click('Confirmar pedido');
  assert.match(page.text(),/Cambió la disponibilidad/);assert(!page.button('Confirmar pedido'));
  assert.deepEqual(JSON.parse(saved.get(key)),cart);assert(!saved.has(key+'.pending'));
});

test('Réplica WhatsApp · open carga sin cotizar, confirm exige aceptación y sólo recover recupera después de la pérdida',async()=>{
  const storage=new Map();
  const page=await screen('wa',[{status:401},draft,quote,pending,quote],storage,replica);
  await page.signIn();
  assert.deepEqual(page.calls.map(c=>c.action),['open','open']);
  assert(!page.button('Sumar '+items[0].sku));
  await page.click('Revisar pedido');
  await Promise.all([page.click('Confirmar pedido'),page.click('Confirmar pedido')]);
  assert.deepEqual(page.calls.at(-1),{url:'/api/invitado/seleccion',action:'confirm',ref,version:draft.version,
    proof:quote.proof,expires:quote.expires,accepted:true});
  await page.click('Comprobar mi pedido');
  assert(!page.button('Revisar pedido')&&!page.button('Confirmar pedido'));
  const back=await screen('wa',[{...draft,recoveryRequired:true},draft,{orderId:168},ack],storage,replica);
  assert.equal(back.calls.length,1);
  for(let i=0;i<3;i++){
    assert(!back.button('Revisar pedido')&&!back.button('Confirmar pedido'));
    await back.click('Comprobar mi pedido');
  }
  assert.match(back.text(),/Pedido recibido · Nº 168/);
  const calls=[...page.calls,...back.calls];
  assert.deepEqual(calls.map(c=>c.action),['open','open','review','confirm','recover','open','recover','recover','recover']);
  for(const call of calls.filter(c=>c.action==='recover'))
    assert.deepEqual(call,{url:'/api/invitado/seleccion',action:'recover',ref,version:draft.version});
  assert.equal(storage.size,0);
});

test('Réplica WhatsApp · precio o cantidad discrepante exige nueva selección y la cotización vencida no habilita el envío',async()=>{
  const stock={...changedPrice,differences:[{sku:items[0].sku,kind:'stock',offered:2}]};
  const page=await screen('wa',[draft,changedPrice,stock,{...quote,expires:1}],new Map(),replica);
  await page.click('Revisar pedido');
  assert(!page.button('Aceptar precio de '+items[0].sku));assert(!page.button('Guardar cambios'));
  assert.match(page.text(),/Consultanos por WhatsApp/);
  await page.click('Revisar pedido');
  assert(!page.button('Aplicar cantidades disponibles'));assert.match(page.text(),/hasta 2 unidades/);
  await page.click('Revisar pedido');
  assert(!page.button('Confirmar pedido'));assert.match(page.text(),/revisión venció/);
  assert(page.calls.every(c=>['open','review'].includes(c.action)&&!('accepted' in c)));
});

test('Réplica WhatsApp · una selección de invitado conserva la edición independiente',async()=>{
  const anonymous={...draft,digital:true,account:false},config={...replica,NEXT_PUBLIC_GUEST_PENDING_V158:'1'};
  const page=await screen('wa',[anonymous],new Map(),config,'',false);
  assert(page.button('Comprar como invitado'));await page.click('Sumar '+items[0].sku);
  assert(page.button('Guardar cambios'));assert(!page.button('Confirmar pedido'));
  assert.deepEqual(page.calls.map(c=>c.action),['open']);
  const signed=await screen('wa',[anonymous],new Map(),config);
  assert(!signed.button('Comprar como invitado')&&!signed.button('Solicitar alta'));
  assert.match(signed.text(),/Verificaremos que esta selección corresponda a tu cuenta/);
});

test('Réplica WhatsApp · ingresar, verificar en ERP y retomar el vínculo interrumpido con la misma versión',async()=>{
  const verified={verified:true,version:8};
  const storage=new Map();
  const page=await screen('wa',[{status:401},{status:401},verified,new Error('corte'),verified,draft],storage,replica,'',false);
  assert.match(page.text(),/ingresá primero a tu cuenta/);
  await page.signIn();
  assert.match(page.text(),/Código de vinculación/);
  assert(!page.button('Usar mi cuenta'));
  await page.verify('00000000');
  assert.equal(page.calls.at(-1).action,'verify');
  assert(!page.button('Revisar pedido')&&!page.button('Comprar como invitado'));
  await page.click('Usar mi cuenta');
  assert(!page.button('Revisar pedido'));
  await page.click('Recargar selección');
  await page.click('Usar mi cuenta');
  assert(page.button('Revisar pedido'));
  assert.match(page.text(),/20 códigos · 83 unidades/);
  assert.deepEqual(page.calls.map(c=>c.action),['open','open','verify','useAccount','open','useAccount']);
  for(const call of page.calls.filter(c=>c.action==='useAccount'))
    assert.deepEqual(call,{url:'/api/invitado/seleccion',ref,action:'useAccount',version:8});
  assert.equal(storage.size,0);
});

test('Réplica WhatsApp · un estado vacío conciliado requiere una nueva revisión explícita',async()=>{
  const page=await screen('wa',[{...draft,recoveryRequired:true},{state:'empty',canConfirm:false},quote],new Map(),replica);
  await page.click('Comprobar mi pedido');
  assert(!page.button('Confirmar pedido'));
  assert.match(page.text(),/Volvé a revisar/);
  assert.deepEqual(page.calls.map(c=>c.action),['open','recover']);
  await page.click('Revisar pedido');
  assert(page.button('Confirmar pedido'));
  assert.deepEqual(page.calls.map(c=>c.action),['open','recover','review']);
});
