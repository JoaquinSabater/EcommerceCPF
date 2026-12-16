// Catálogo 1.5.2. El servidor entrega exclusivamente el contenido comercial vigente.
// Las fichas son del ítem. Marca, modelo, código y condiciones siguen siendo de la variante.
export type SearchItem = {
  sku:string; title:string; brand:string; model:string; category:string; description:string;
  kind?:string; commercial?:string; synonyms?:readonly string[];
};
export type Query = {q:string; tipo?:string; marca?:string; modelo?:string; familia?:string};

const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/\+/g,' plus ').replace(/[^a-z0-9]+/g,' ').trim()
  .replace(/\bi phone\b/g,'iphone').replace(/\bpro max\b/g,'promax')
  .replace(/\b([agsmjtzeckf]) (\d{1,3}(?!m\b)[a-z]?)\b/g,'$1$2')
  .replace(/\b(\d+) ?(promax|pro|max|plus|ultra|mini|lite|se|fe)\b/g,'$1 $2');
const brand=(s:string)=>norm(s).replace(/\bapple\b/g,'iphone').replace(/\bmoto\b/g,'motorola');
const model=(s:string)=>norm(s).replace(/^(iphone|galaxy|samsung|motorola|moto) /,'');
const camera=/\b(camaras?|lentes?|lens|camera)\b/;
const screen=/\b(pantallas?|screen|templados?|privacy)\b/;
const cases=/\b(fundas?|carcasas?|cases?|cover|cubiertas?)\b/;
const tablet=/\b(tablets?|tabletas?|ipad|pad)\b/;
const qualifiers=/^(?:pro|promax|max|plus|mini|ultra|lite|se|fe|[45]g|air|neo|edge|play|power)$/;
const device=(w:string)=>/^[a-z]{1,4}\d+[a-z]?$/.test(w)&&!qualifiers.test(w);
const connector=/^(?:de|del|en|con|a|al|mi|tu|su|que|para|el|la|las|los|un|una|celular|celu|telefono|phone|quiero|quisiera|necesito|busco|tenes|tenemos|hay|me|por|favor|protectores?|protector|proteccion)$/;
const makeWord=/^(?:iphone|galaxy|samsung|motorola|xiaomi|redmi|huawei|nokia|oppo|realme|honor|poco|infinix)$/;

// 1.6.4 · Sólo se descomponen rótulos con equipos completos a ambos lados.
// A20/A30 comparte un SKU. En A20/30, A52 4G/5G o S25/Ultra faltaría
// inventar parte de un nombre, de modo que se conserva el rótulo completo.
const separator=/[\/|,;]/;
export function modelOptions(raw:string):string[]{
  const whole=[raw.trim()];
  if(!separator.test(raw))return whole;
  const parts=raw.split(separator).map(s=>s.trim());
  const names=parts.map(model);
  if(new Set(names).size!==names.length)return whole;
  let numeric:boolean|undefined;
  const makes=new Set<string>();
  for(const part of parts){
    if(!/^[\p{L}\p{N}\s+-]+$/u.test(part))return whole;
    const words=brand(part).split(' ');
    let start=0;
    while(start<words.length&&(makeWord.test(words[start])||words[start]==='note')){
      if(words[start]!=='galaxy'&&words[start]!=='note')makes.add(words[start]);
      start++;
    }
    const [id,...suffix]=words.slice(start);
    if(!id||!suffix.every(w=>qualifiers.test(w)))return whole;
    const number=/^\d{1,3}[a-z]?$/.test(id)&&!qualifiers.test(id);
    if(!number&&!device(id))return whole;
    if(numeric!==undefined&&number!==numeric)return whole;
    numeric=number;
  }
  return makes.size>1?whole:parts;
}

// Equivalencias lingüísticas de uso. Cada concepto debe figurar en el producto o su ficha.
// No se asocian frases a códigos, modelos ni respuestas predeterminadas.
function concepts(text:string){
  return text
    .replace(/\b(?:privacy|privacidad|anti ?(?:espias?|miradas?)|no (?:me |se |te )?(?:puedan? )?(?:vean?|ver|miren?|mirar))\b/g,'privacidad')
    .replace(/\b(?:calcos?|calcomanias?)\b/g,'calco')
    .replace(/\b(?:dedos?)\b/g,'dedo')
    .replace(/\b(?:agarr(?:ar|e|es|a)|sujet(?:ar|a)|sostener|sostiene|sujecion)\b/g,'agarre')
    .replace(/\b(adhesivo|sticker|anillo|popsocket|soporte|templado)s\b/g,'$1');
}

function typeIn(text:string):string {
  return tablet.test(text)?'tablet':cases.test(text)?'funda':camera.test(text)?'camara':
    screen.test(text)?'pantalla':/\bcables?\b/.test(text)?'cable':/\bcargadores?\b/.test(text)?'cargador':
    /\bauriculares?\b/.test(text)?'auricular':'';
}

// Ante un título de diseño y sin sinónimo de familia, se admite una identificación
// explícita al inicio de la ficha. Mencionar una cámara como atributo no alcanza.
function describedType(description:string){
  const start=description.replace(/^(?:un|una|el|la) /,'');
  if(/^(?:fundas?|carcasas?|cases?|cubiertas?)\b/.test(start))return tablet.test(start.split(' ').slice(0,5).join(' '))?'tablet':'funda';
  const protection=/^(?:protector|proteccion|vidrio(?: templado)?|lamina) (?:de |para )?(?:la )?(camaras?|lentes?|pantallas?)\b/.exec(start);
  if(protection)return camera.test(protection[1])?'camara':'pantalla';
  if(/^vidrio (?:templado|de privacidad|privacy|antiespia)\b/.test(start))return 'pantalla';
  return '';
}

type Terms={source:string; phrases:Set<string>; aliases:Set<string>; detail:Set<string>; kind:string};
// Las variantes comparten el arreglo inmutable de la ficha. Una nueva edición trae otro
// arreglo. La memoria se libera junto con el índice de origen. Jamás se guardan consultas.
const cache=new WeakMap<readonly string[],Terms>();
function prepare(item:SearchItem):Terms|undefined {
  const source=item.commercial||'', names=item.synonyms;
  if(!source&&!names?.length)return;
  const key=names&&Object.isFrozen(names)?names:undefined;
  const prior=key&&cache.get(key);
  if(prior&&prior.source===source)return prior;
  const normalized=(names||[]).map(norm).filter(Boolean);
  const phrases=new Set(normalized.map(concepts));
  const aliases=new Set([...normalized,...phrases].flatMap(s=>s.split(' ')));
  const normalizedDetail=norm(source);
  const detail=new Set((normalizedDetail+' '+concepts(normalizedDetail)).split(' '));
  const kinds=new Set(normalized.map(typeIn).filter(Boolean));
  // Un texto que menciona la cámara como atributo de una funda no declara otra familia.
  const kind=kinds.size===1?[...kinds][0]:kinds.size===0?describedType(normalizedDetail):'';
  const result={source,phrases,aliases,detail,kind};
  if(key)cache.set(key,result);
  return result;
}

export function classify(item:SearchItem):string {
  if(item.kind)return item.kind;
  const t=norm(item.title), c=norm(item.category);
  if(tablet.test(t+' '+c+' '+norm(item.model))&&(cases.test(t+' '+c)||c==='flip wallet'))return 'tablet';
  if(cases.test(c)||/^(?:silicona|lisas|diseno|magsafe|transparentes|flip wallet|protectores (?:silicona|lisos|diseno|transparentes|magsafe))$/.test(c))return 'funda';
  if(camera.test(c))return 'camara';
  if(cases.test(t)&&!/^vidrios?\b/.test(c))return 'funda';
  if(camera.test(t)&&/\b(protector|vidrio|lamina|lente)\b/.test(t))return 'camara';
  if(screen.test(t+' '+c))return 'pantalla';
  if(/^cable\b/.test(t))return 'cable';
  if(/^cargador\b/.test(t))return 'cargador';
  if(/^(?:tws|auricular)/.test(t))return 'auricular';
  const type=prepare(item)?.kind;
  if(/^vidrios?\b/.test(c)||/^vidrio\b/.test(t)){
    if(type==='camara'||type==='pantalla')return type;
    return /^vidrio\b/.test(t)?'pantalla':'otro';
  }
  return type||'otro';
}

function queryWords(q:string,kind:string,glass:boolean){
  const terms=concepts(q).split(' ');
  // «Para pegar atrás» describe el uso habitual de un calco. Mantener los demás
  // términos del pedido, por ejemplo el diseño y el modelo.
  const decal=terms.includes('calco')||terms.includes('sticker');
  const hand=terms.includes('dedo')&&terms.includes('agarre');
  return [...new Set(terms.filter(w=>{
    if(!w||connector.test(w))return false;
    if(decal&&/^(?:pegar|adherir|atras|dorso|trasera)$/.test(w))return false;
    if(hand&&w==='soporte')return false;
    if((glass||kind==='camara'||kind==='pantalla')&&/^(vidrios?|glass)$/.test(w))return false;
    return !(kind&&(cases.test(w)||tablet.test(w)||camera.test(w)||/^(?:pantallas?|screen|cables?|cargadores?|auriculares?)$/.test(w)));
  }).map(brand))];
}

// Coincidencias parciales solo en palabras comerciales largas. Nunca en marcas,
// cantidades, códigos, generaciones ni calificadores de modelo.
function matchTerm(w:string,identity:Set<string>,terms:Terms|undefined,title:string[]):number {
  if(identity.has(w))return 6;
  if(!terms||/\d/.test(w)||qualifiers.test(w)||makeWord.test(w))return 0;
  if(terms.aliases.has(w))return 5;
  if(terms.detail.has(w))return 3;
  if(w.length>=5){
    const prefix=(token:string)=>token.startsWith(w)&&/^[a-z]+$/.test(token);
    if(title.some(prefix))return 2;
    for(const token of terms.aliases)if(prefix(token))return 2;
    for(const token of terms.detail)if(prefix(token))return 1;
  }
  return 0;
}

export function buscar<T extends SearchItem>(productos:readonly T[],query:Query,sharedModels=false):{productos:T[];aclaracion:string[]}{
  const raw=query.q.trim(), upper=raw.toUpperCase();
  const q=norm(raw),family=norm(query.familia||''),make=brand(query.marca||''),mod=model(query.modelo||'');
  const allowed=(item:T)=>(!family||norm(item.category)===family)&&(!make||brand(item.brand)===make)&&
    (!mod||model(item.model)===mod||sharedModels&&modelOptions(item.model).some(part=>model(part)===mod));
  const exact=raw&&productos.find(x=>x.sku===upper);
  if(exact)return {productos:allowed(exact)&&(!query.tipo||query.tipo===classify(exact))?[exact]:[],aclaracion:[]};
  const fromText=typeIn(q);
  if(query.tipo&&fromText&&query.tipo!==fromText)return {productos:[],aclaracion:[]};
  const kind=query.tipo||fromText;
  const glass=!kind&&/\b(vidrios?|glass)\b/.test(q);
  const ambiguous=glass||!kind&&/\b(protectores?|protector|proteccion)\b/.test(q);
  const types=glass?['camara','pantalla']:['funda','camara','pantalla'];
  const words=queryWords(q,kind,glass);
  const models=words.filter(device);
  const numbers=words.filter(w=>/^\d+$/.test(w));
  const suffix=words.filter(w=>qualifiers.test(w));
  const phone=models.length>0||numbers.length>0&&(words.some(w=>makeWord.test(w))||suffix.length>0);
  // En «Silky 2.0 Samsung» la edición del diseño no es un número de teléfono.
  // Mantener los términos de búsqueda y la coincidencia estricta si se indicó
  // un modelo, un calificador u otro número además de la edición.
  const edition=phone&&!models.length&&!suffix.length?raw.match(/\b\d+[.,]\d+\b/g):null;
  const designVersion=edition?.length===1&&!/\d/.test(raw.replace(edition[0],''))?
    edition[0].replace(',','.'):undefined;
  const agrees=(labels:string[])=>models.every(w=>labels.includes(w))&&
    (models.length>0||numbers.some(w=>labels.includes(w)))&&
    labels.every(w=>!qualifiers.test(w)||suffix.includes(w))&&suffix.every(w=>labels.includes(w));
  const phrase=concepts(q);
  const candidates:{item:T;score:number}[]=[];
  const kinds=new Set<string>();
  for(const item of productos){
    if(!allowed(item))continue;
    const type=kind||ambiguous?classify(item):'';
    if(kind&&type!==kind||ambiguous&&!types.includes(type))continue;
    let score=0;
    if(words.length){
      let m=model(item.model);
      // «14» tampoco identifica el «14 Pro Max» de un rótulo compartido,
      // aunque en la consulta falte «iPhone». Omitir los números de diseño.
      const multi=separator.test(item.model);
      const versionInTitle=designVersion&&item.title.match(/\b\d+[.,]\d+\b/g)?.some(v=>v.replace(',','.')===designVersion);
      const matchPhone=phone&&!versionInTitle;
      const numeric=sharedModels&&multi&&!phone&&numbers.length===1&&
        m.split(' ').includes(numbers[0])&&!norm(item.title).split(' ').includes(numbers[0]);
      if((matchPhone||numeric)&&multi){
        if(!sharedModels){
          if(!mod&&!q.includes(m))continue;
        }else if(!(' '+q+' ').includes(' '+m+' ')){
          // El equipo y todos sus calificadores deben coincidir en una sola opción.
          // La identidad, precio y disponibilidad siguen perteneciendo al SKU original.
          const options=modelOptions(item.model);
          if(options.length<2)continue;
          const match=options.map(model).find(name=>agrees(name.split(' ')));
          if(!match)continue;
          m=match;
        }
      }
      const labels=m.split(' ');
      if((matchPhone||numeric)&&!agrees(labels))continue;
      const ownBrand=brand(item.brand), title=concepts(norm(item.title));
      const brandLabels=ownBrand.split(' ');
      if(words.some(w=>makeWord.test(w)&&!brandLabels.includes(w)&&!labels.includes(w)&&
          !(w==='galaxy'&&brandLabels.includes('samsung'))))continue;
      const tokens=new Set((title+' '+concepts(norm(item.category))+' '+ownBrand+' '+m+' '+item.sku.toLowerCase()).split(' '));
      if(tokens.has('samsung'))tokens.add('galaxy');
      const terms=prepare(item);
      const titleWords=title.split(' ');
      for(const w of words){
        const weight=matchTerm(w,tokens,terms,titleWords);
        if(!weight){score=0;break}
        score+=weight;
      }
      if(!score)continue;
      if(phrase===m||phrase===ownBrand+' '+m)score+=100;
      if(title===phrase)score+=40;
      else if(terms?.phrases.has(phrase))score+=30;
    }
    candidates.push({item,score});kinds.add(type);
  }
  const options=ambiguous?types.filter(k=>kinds.has(k)):[];
  if(options.length>1)return {productos:[],aclaracion:options};
  // Orden estable. Los empates conservan el orden de entrada del canal.
  if(words.length)candidates.sort((a,b)=>b.score-a.score);
  return {productos:candidates.map(c=>c.item),aclaracion:[]};
}
