// 1.5.10 · Contrato compartido por el formulario y el servidor. Los controles de
// formato no prueban titularidad, existencia del comercio ni habilitación.
export type GuestProfile={
  business:string;
  cuit:string;
  contact:string;
  phone:string;
  email:string;
  address:string;
  city:string;
  province:string;
  zip:string;
  nombre:string;
  apellido:string;
  provincia_id:number;
  localidad_id:number;
  condicion_iva_id:number;
};
export type GuestCatalogs={
  provincias:{id:number;nombre:string}[];
  iva:{id:number;descripcion:string}[];
};
export type GuestLocalities={
  localidades:{id:number;nombre:string;provincia_id:number;codigopostal:string|null}[];
};

type Field=keyof GuestProfile;
// El orden también define la serialización de la ficha para la aceptación.
export const guestLimits:Readonly<Record<Field,number>>={
  business:80,cuit:16,contact:80,phone:25,email:120,address:120,city:80,province:60,zip:10,
  nombre:100,apellido:100,provincia_id:16,localidad_id:16,condicion_iva_id:16
};
const fields=Object.keys(guestLimits) as Field[];
function verifyCuit(digits:string){
  if(!/^(?:20|23|24|27|30|33|34)\d{9}$/.test(digits)||/^(\d)\1+$/.test(digits))return false;
  const factors=[5,4,3,2,7,6,5,4,3,2,1];
  return factors.reduce((sum,factor,i)=>sum+factor*Number(digits[i]),0)%11===0;
}

function clean(key:Field,raw:unknown):string|number|null{
  if(key==='provincia_id'||key==='localidad_id'||key==='condicion_iva_id')
    return typeof raw==='number'&&Number.isSafeInteger(raw)&&raw>0?raw:null;
  if(typeof raw!=='string'||raw.length>512||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(raw))return null;
  if(key==='nombre'||key==='apellido'){
    const name=raw.trim().normalize('NFC');
    return name&&Array.from(name).length<=guestLimits[key]?name:null;
  }
  if(raw.length>guestLimits[key])return null;
  // El servidor exige coincidencia exacta con los nombres del padrón por ID.
  if(key==='province'||key==='city')return raw.trim()?raw:null;
  const value=raw.normalize('NFC').trim().replace(/\s+/gu,' ');
  switch(key){
    case 'cuit':{
      if(!/^\d{2}[ -]?\d{8}[ -]?\d$/.test(value))return null;
      const digits=value.replace(/[ -]/g,'');
      return verifyCuit(digits)?digits:null;
    }
    case 'phone':{
      if(!/^\+?[\d ()-]+$/.test(value))return null;
      const digits=value.replace(/[+ ()-]/g,'');
      return /^\d{10,15}$/.test(digits)&&!/^(\d)\1+$/.test(digits)?digits:null;
    }
    case 'email':{
      const email=value.toLowerCase();
      const [user,domain,...rest]=email.split('@');
      if(rest.length||!user||user.length>64||!domain||!/[.][a-z]{2,63}$/.test(domain))return null;
      if(!/^[a-z0-9_+'%.-]+$/.test(user)||user.startsWith('.')||user.endsWith('.')||user.includes('..'))return null;
      return domain.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))?email:null;
    }
    case 'zip':{
      const zip=value.toUpperCase().replace(/ /g,'');
      return /^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(zip)&&!zip.includes('0000')?zip:null;
    }
    case 'address':return value.length>=4&&/\p{L}/u.test(value)?value:null;
    case 'business':return value.length>=2&&/[\p{L}\d]/u.test(value)?value:null;
    default:return value.length>=2&&/\p{L}/u.test(value)?value:null;
  }
}

export function guestInvalidFields(profile:GuestProfile):Field[]{
  return fields.filter(key=>clean(key,profile[key])===null);
}
export function normalizeGuestProfile(input:unknown):GuestProfile|null{
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const proto=Object.getPrototypeOf(input);
  if((proto!==Object.prototype&&proto!==null)||Reflect.ownKeys(input).length!==fields.length)return null;
  const profile:Partial<Record<Field,string|number>>={};
  for(const key of fields){
    const property=Object.getOwnPropertyDescriptor(input,key);
    if(!property?.enumerable||!('value' in property))return null;
    const value=clean(key,property.value);
    if(value===null)return null;
    profile[key]=value;
  }
  return profile as GuestProfile;
}
