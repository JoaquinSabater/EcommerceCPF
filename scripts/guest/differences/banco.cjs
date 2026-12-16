'use strict';
// Simulador en memoria de las consultas parametrizadas. Sin .env, red ni conexión real.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {compileFunction}=require('node:vm');
const ts=require('typescript');
const lista=require('../precios.cjs');
const sku=n=>'PROTEC'+String(n).padStart(4,'0');
const hash=x=>createHash('sha256').update(x).digest('hex');

function banco(n=20){
  const env={GUEST_LIST_FILE_ID:'lista-sintetica',GUEST_CATALOG_V154:'1',GUEST_ERP_SHEETS:'1',GUEST_GALLERY_V153:'1'};
  const cache=new Map();
  const load=name=>{
    if(cache.has(name))return cache.get(name);
    if(['node:crypto','node:path','node:fs'].includes(name))return require(name);
    if(name==='@/data/mysql')return {db};
    if(name==='@/data/data')return {crearPedidoPreliminar:()=>{throw Error('No debe guardar pedidos')}};
    if(name==='./auth')return {verifyAuth:()=>({authenticated:true,user:{id:37,authenticatedByPassword:true}}),isAdmin:()=>false};
    assert(/^\.\/(?:guest[A-Za-z]+|guestRanking164|erp168|erpTransport168|armMode|cartStore|resolveCartDraft|catalog(?:Search|Index))$/.test(name));
    const file=join(__dirname,'../../../src/lib',name+'.ts');
    const out=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
    }});
    const mod={};
    compileFunction(out.outputText,['require','exports','process'],{filename:file})(load,mod,{env});
    cache.set(name,mod);
    return mod;
  };
  const articles=Array.from({length:n},(_,i)=>({sku:sku(i+1),item_id:i+1,model:'A'+(i+1),
    title:'Protector de cámara',brand:'Samsung',category:'Vidrios',cover:null,photo:null,
    unit_cents:i?250:200,step:1}));
  const stocks=new Map(articles.map(it=>[it.sku,25]));
  const items=articles.map(({sku,unit_cents},i)=>({sku,unitCents:unit_cents,cantidad:i?4:5}));
  const edit=(id,text)=>{
    const approved=JSON.stringify({descripcion:'Vidrio de ensayo '+id,sinonimos:['protector de cámara',text]});
    return {item_id:id,approved,tag:hash(approved)};
  };
  const sheets=articles.map(row=>edit(row.item_id,'lente'));
  const flags={alta_verificada:1,condiciones_verificadas:1,revision:2,auth_id:2,vendedor_id:1,tecnico:0,
    referencia:'solo-prueba',vence:Date.now()+3300000,recompra_verificada:0};
  const data={env,load,articles,items,stocks,sheets,edit,flags,list:lista(articles),reads:0,bySku:0,stockReads:0};
  const db={async execute(sql,args){
    // Permite intercalar varias solicitudes, sin simular costes de socket o de MySQL.
    await new Promise(done=>setImmediate(done));
    assert.match(sql,/^SELECT/);
    if(sql.startsWith('SELECT DATABASE()'))return [[{base:'cpf_carrito_ensayo',sin_red:1}]];
    if(sql.includes('carrito_invitado_lista_arm'))return [[data.list]];
    if(sql.includes('FROM information_schema.tables')&&sql.includes('carrito_recompra_acuses'))return [[]];
    if(sql.includes('FROM carrito_invitado_acuses'))return [data.prior??[]];
    if(sql.includes('FROM clientes c WHERE'))return [args[0]===37?[{id:37}]:[]];
    if(sql.includes('FROM carrito_invitado_habilitacion'))return [[flags]];
    if(sql.includes('FROM articulos a JOIN')){
      assert.match(sql,/cp.id = 1/);
      assert.match(sql,/contenido_especial/);
      data.bySku++;
      const ids=new Set(args.slice(1));
      return [articles.filter(row=>ids.has(row.sku)).reverse().map(row=>({
        codigo_interno:row.sku,modelo:row.model,item_nombre:row.title,item_id:row.item_id,
        subcategoria_id:1,marca_id:3,marca_nombre:row.brand,subcategoria_nombre:row.category,
        precio_venta:row.unit_cents/100,stock_real:stocks.get(row.sku),de_a_10:row.step===10?1:0,
        distribuidor:0,promo:0,...row.override,
      }))];
    }
    if(sql.startsWith('SELECT a.codigo_interno AS sku')){data.reads++;return [articles]}
    if(sql.includes('JSON_TABLE')){
      const content=sql.includes('AS approved');
      return [JSON.parse(args[0]).map(i=>content?sheets[i-1]:{item_id:i,tag:sheets[i-1].tag})];
    }
    if(sql.includes(' AS libre FROM articulos')){
      data.stockReads++;
      return [args.map(sku=>({sku,libre:stocks.get(sku)}))];
    }
    throw Error('Consulta ajena al ensayo');
  }};
  return {...{db,lista},data,load,sku,...load('./guestDifferences'),...load('./guestSearch')};
}
module.exports=banco;
