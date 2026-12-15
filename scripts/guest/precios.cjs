const {createHash}=require('node:crypto');
module.exports=(products,change={})=>{
 const filasJson=JSON.stringify(products.map(p=>({sku:p.sku,centavos:Number(p.unit_cents),minimo:Number(p.step)})));
 return {archivo:'lista-sintetica',estado:'activa',version:'11.0',comprobada:Date.now(),
   vence:null,venceEn:null,cantidad:products.length,shaFilas:createHash('sha256').update(filasJson).digest('hex'),filasJson,...change};
};
