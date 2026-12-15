// Sólo para compilar sin descargar tipografías. Next trae copias locales de Geist.
const path=require('node:path');
module.exports=new Proxy({}, {get(_,url){
  if(typeof url!=='string' || !url.includes('family=Geist'))return undefined;
  const mono=/Geist(\+|%20)Mono/.test(url);
  const file=path.resolve('node_modules/next/dist/next-devtools/server/font',mono?'geist-mono-latin.woff2':'geist-latin.woff2');
  return "/* latin */\n@font-face {\n font-family: 'Geist"+(mono?' Mono':'')+"';\n font-style: normal;\n font-weight: 100 900;\n src: url("+file+") format('woff2');\n}";
}});
