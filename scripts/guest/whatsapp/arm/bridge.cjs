'use strict';
// ARM 1.25.1 → carrito 1.5.5 y 1.5.6. Servidor a servidor, transporte inyectado. Sin canal de envío.
const {createHmac} = require('node:crypto');
function assert(ok,error){if(!ok)throw new Error(error)}
const text = (s,re) => typeof s==='string' && re.test(s);
const positive = n => Number.isSafeInteger(n) && n>0;
// Sólo el servicio que identificó al comercio completa estos metadatos. Nunca salen al chat.
function captureFields(value){
  const hex=/^[a-f0-9]{32}$/;
  assert(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===4&&
    ['prospectId','commerce','origin','originRef'].every(k=>Object.hasOwn(value,k))&&
    positive(value.prospectId)&&text(value.commerce,hex)&&text(value.originRef,hex)&&
    ['web','campana','referido','organico','otro'].includes(value.origin),'CAPTURE');
  const {prospectId,commerce,origin,originRef}=value;
  return {prospectId,commerce,origin,originRef};
}
function command(action,{series,subject,revision,accountId=null,generation,capture}){
  assert(['register','issue','code','accountCode','status','bind','renew','revoke'].includes(action),'ACTION');
  assert(text(series,/^[a-f0-9]{32}$/) && text(subject,/^[a-f0-9]{32}$/) && positive(revision),'IDENTITY');
  const cmd={action,series,subject,revision};
  if(action==='register'||(action==='issue'&&capture!==undefined)){
    assert(accountId===null,'ACCOUNT');
    cmd.capture=captureFields(capture);
  }
  if(action==='issue'||action==='bind'){
    assert(positive(accountId)||action==='issue'&&accountId===null,'ACCOUNT');
    cmd.accountId=accountId;
  }
  if(action==='renew'){assert(positive(generation),'GENERATION');cmd.generation=generation;}
  return cmd;
}
function issue({items,...args}){
  const cmd=command('issue',args);
  assert(Array.isArray(items)&&items.length>=1&&items.length<=20,'LIMIT');
  const seen=new Set();
  cmd.items=items.map(({sku,cantidad,unitCents,title})=>{
    assert(text(sku,/^[A-Z0-9]{7,30}$/)&&!seen.has(sku),'SKU');
    assert(positive(cantidad)&&cantidad<=9999&&positive(unitCents)&&unitCents<10000000,'LINE');
    assert(typeof title==='string' && title.trim() && title.length<=120 && !/[<>\p{Cc}\p{Cf}]/u.test(title),'TITLE');
    seen.add(sku);
    return {sku,cantidad,unitCents,title:title.trim()};
  });
  return cmd;
}
function signed(payload,secret,timestamp=Math.floor(Date.now()/1000)){
  assert((Buffer.isBuffer(secret)||typeof secret==='string')&&secret.length>=32,'CONFIG');
  assert(/^\d{10}$/.test(String(timestamp)),'TIME');
  const body=JSON.stringify(payload);
  const signature=createHmac('sha256',secret).update(String(timestamp)+'.'+body).digest('hex');
  return {method:'POST',headers:{'content-type':'application/json','x-cpf-time':String(timestamp),'x-cpf-signature':signature},body};
}
module.exports={command,issue,signed};

// En el ARM, capturar la revisión congelada JUSTO ANTES del nodo de PDF.
// El vínculo de identidad y la serie provienen del chat verificado por el servidor.
// Ninguna cantidad, identidad ni precio proviene del enlace o navegador.
function capture({cat,requested,verifiedChat,recipient,series,subject,revision,accountId=null,capture:source},now=Date.now()){
  assert(requested===true && verifiedChat===true && typeof recipient==='string' && recipient.length>0,'CONSENT');
  assert(cat?.request?.category==='visual122' && cat.cotizacion125===true && cat.sinPrecio===false,'QUOTE');
  assert(text(cat.listId,/^[a-f0-9]{64}$/) && positive(cat.until) && positive(cat.start)
    && cat.start<=now && cat.until>now && now-cat.start<=90000,'EXPIRED');
  assert(Array.isArray(cat.items)&&Array.isArray(cat.refs)&&Array.isArray(cat.batch)
    &&cat.items.length===cat.refs.length&&cat.refs.length===cat.batch.length,'PARTIAL');
  const items=cat.items.map((row,i)=>{
    const {sku,cantidad,centavos,marca,modelo,articulo,key,minimo}=row;
    assert(cat.refs[row.pos-1]===sku&&cat.batch[i]?.[0]===sku&&cat.batch[i]?.[1]===centavos,'PARTIAL');
    assert(!row.aproximada && [1,10].includes(minimo) && positive(cantidad)&&cantidad%minimo===0 && key,'QUANTITY');
    assert(typeof articulo==='string'&&articulo.trim(),'TITLE');
    return {sku,cantidad,unitCents:centavos,title:[key.startsWith('camara-')?'Protector de cámara':'',articulo,marca,modelo].filter(Boolean).join(' ')};
  });
  const payload=issue({series,subject,revision,accountId,items,capture:source});
  return Object.freeze({frozen:JSON.stringify(cat),body:JSON.stringify(payload),recipient});
}
// Generar la solicitud sólo después del segundo cotejo del ERP y de la carga del PDF.
// No alterar el documento si el emisor no responde o si el mecanismo está inactivo.
function fromChecked(snapshot,{cat,prepared,outgoing},now=Date.now()){
  assert(snapshot.frozen===JSON.stringify(cat) && now>=cat.start && now-cat.start<=90000 && now<cat.until,'STALE');
  assert(prepared?.listo===true&&prepared.sinPrecio===false&&prepared.caption===cat.caption&&
    JSON.stringify(prepared.lines)===JSON.stringify(cat.items.map(x=>[x.sku,x.centavos]))&&
    JSON.stringify(prepared.keys)===JSON.stringify([...new Set(cat.items.map(x=>x.key))]),'DOCUMENT');
  const result=JSON.parse(outgoing.payload);
  assert(outgoing.bajaSolicitada===false&&!outgoing.paseMotivo&&outgoing.phone===snapshot.recipient
    &&result.messaging_product==='whatsapp'&&result.recipient_type==='individual'&&result.to===snapshot.recipient
    &&result.type==='document'&&text(result.document?.id,/^\d{5,28}$/)&&result.document.filename===prepared.filename
    &&result.document.caption===outgoing.text&&JSON.stringify(outgoing.armRefs)===JSON.stringify(cat.refs),'RETAINED');
  return JSON.parse(snapshot.body);
}
module.exports.capture=capture;
module.exports.fromChecked=fromChecked;

function caption({origin,issued,revision,caption},now=Date.now()){
  assert(typeof origin==='string'&&origin.startsWith('https://')&&new URL(origin).origin===origin,'ORIGIN');
  assert(positive(revision)&&issued?.revision===revision&&positive(issued.expires)&&issued.expires>now,'REVISION');
  const prefix=origin+'/invitado/seleccion#';
  assert(typeof issued.url==='string'&&issued.url.startsWith(prefix)&&text(issued.url.slice(prefix.length),/^[a-f0-9]{64}$/),'URL');
  assert(typeof caption==='string'&&caption.trim()&&!caption.includes('/invitado/seleccion#'),'CAPTION');
  const value=caption.trim()+'\n\nRevisar mi selección\n'+issued.url;
  assert(value.length<=1024,'LENGTH');
  return value;
}
// El callback transport corresponde al backend de ensayo autorizado. Los datos de
// firma y los códigos de verificación quedan fuera del texto y del enlace.
async function attach({origin,secret,snapshot,checked,transport}){
  const body=fromChecked(snapshot,checked);
  const issued=await transport('/api/invitado/arm',signed(body,secret));
  const current=fromChecked(snapshot,checked);
  const text=caption({origin,issued,revision:current.revision,caption:checked.outgoing.text});
  const payload=JSON.parse(checked.outgoing.payload);
  payload.document.caption=text;
  return {...checked.outgoing,text,payload:JSON.stringify(payload)};
}
module.exports.caption=caption;
module.exports.attach=attach;
