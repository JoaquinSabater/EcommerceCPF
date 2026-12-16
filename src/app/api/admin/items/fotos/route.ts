import type {NextRequest} from 'next/server';
import {randomBytes} from 'node:crypto';
import {v2 as cloudinary,type UploadApiResponse} from 'cloudinary';
import {db} from '@/data/mysql';
import {requireAdmin} from '@/lib/auth';
import {getRateLimiter,RateLimitConfigs} from '@/lib/rate-limit';
import {guestImages} from '@/lib/guestImages';
import {readPhotos,savePhoto} from '@/lib/adminPhotos167';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const limit=5*1024*1024;
const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'
}});
const error=(status:number,message:string)=>reply(status,{error:message});
const missing=()=>error(404,'Fotos no disponibles para este ítem.');
function access(req:NextRequest){
  if(process.env.ADMIN_PHOTOS_V167!=='1'||process.env.NEXT_PUBLIC_ADMIN_PHOTOS_V167!=='1')return missing();
  const auth=requireAdmin(req);
  if(auth instanceof Response)return auth;
  if(auth.user.authenticatedByPassword!==true||!Number.isSafeInteger(auth.user.id)||auth.user.id<=0)
    return error(403,'Ingresá con tu cuenta de administración y contraseña.');
  const url=new URL(req.url);
  const id=url.searchParams.get('id');
  if(!id||!/^[1-9][0-9]{0,9}$/.test(id)||url.searchParams.size!==1)return missing();
  if(req.headers.has('sec-fetch-site')&&req.headers.get('sec-fetch-site')!=='same-origin')
    return error(403,'Abrí el administrador desde la tienda.');
  return {actor:auth.user.id,id:Number(id),origin:url.origin};
}
function failure(e:unknown){
  const code=(e as {code?:string}|null)?.code;
  if(code==='MISSING')return missing();
  if(code==='CONFLICT')return error(409,'La ficha cambió o tiene varias filas. Volvé a consultarla.');
  if(code==='INVALID')return error(400,'Revisá la foto y su posición.');
  return error(503,'No pudimos verificar el resultado. Volvé a consultar las fotos del ítem.');
}
export async function GET(req:NextRequest){
  const who=access(req);
  if(who instanceof Response)return who;
  try{return reply(200,await readPhotos(db,who.id))}catch(e){return failure(e)}
}

// Limitar también la lectura del cuerpo, independientemente del tamaño declarado.
async function form(req:NextRequest){
  const type=req.headers.get('content-type')??'';
  if(!/^multipart\/form-data\s*;/i.test(type)||!req.body)return null;
  const max=limit+16384;
  if(Number(req.headers.get('content-length'))>max)return null;
  const reader=req.body.getReader(),parts:Uint8Array[]=[];
  let count=0;
  try{
    while(true){
      const part=await reader.read();
      if(part.done)break;
      count+=part.value.byteLength;
      if(count>max){await reader.cancel();return null}
      parts.push(part.value);
    }
    return await new Response(Buffer.concat(parts),{headers:{'Content-Type':type}}).formData();
  }catch{return null}finally{reader.releaseLock()}
}
function format(bytes:Buffer){
  if(bytes.length<16)return null;
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'png';
  if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'webp';
  return null;
}
async function upload(bytes:Buffer,publicId:string){
  const cloud_name=process.env.CLOUDINARY_CLOUD_NAME;
  const api_key=process.env.CLOUDINARY_API_KEY,api_secret=process.env.CLOUDINARY_API_SECRET;
  if(!cloud_name||!api_key||!api_secret)throw Error();
  const result=await new Promise<UploadApiResponse>((resolve,reject)=>{
    cloudinary.uploader.upload_stream({
      cloud_name,api_key,api_secret,resource_type:'image',public_id:publicId,overwrite:false,
      allowed_formats:['jpg','jpeg','png','webp'],timeout:25000,
      transformation:[{width:1600,height:1600,crop:'limit',quality:'auto'}]
    },(err,value)=>err||!value?reject(Error()):resolve(value)).end(bytes);
  });
  if(result.public_id!==publicId||result.resource_type!=='image'||result.existing||
     !['jpg','jpeg','png','webp'].includes(result.format)||!(result.width>0&&result.height>0))throw Error();
  return result;
}

export async function POST(req:NextRequest){
  const who=access(req);
  if(who instanceof Response)return who;
  if(!who.origin.startsWith('https://')||req.headers.get('origin')!==who.origin)
    return error(403,'Volvé a abrir el administrador desde el sitio seguro.');
  const {maxRequests,windowMs,blockDurationMs}=RateLimitConfigs.upload;
  if(!getRateLimiter().check('admin-photo:'+who.actor,maxRequests,windowMs,blockDurationMs).allowed)
    return error(429,'Se alcanzó el límite de cargas. Probá más tarde.');
  const body=await form(req);
  const slot=body?.get('slot'),version=body?.get('version'),file=body?.get('file');
  if(!body||[...body.keys()].length!==3||typeof slot!=='string'||
    !['cover','photo','photo2','photo3','photo4'].includes(slot)||
    typeof version!=='string'||!/^[a-f0-9]{64}$/.test(version)||
    !file||typeof file==='string'||!file.size||file.size>limit)
    return error(400,'Elegí una posición y un archivo de hasta 5 MB.');
  const bytes=Buffer.from(await file.arrayBuffer());
  const ext=format(bytes);
  if(!ext||file.type!=='image/'+ext)return error(415,'Usá una imagen JPG, PNG o WebP.');
  try{
    const before=await readPhotos(db,who.id);
    if(before.version!==version)return failure({code:'CONFLICT'});
    const folder=slot==='cover'?'portada':'galeria';
    const id='productos/'+who.id+'/'+folder+'/img_'+randomBytes(16).toString('hex');
    const url=guestImages({item_id:who.id,cover:id}).image;
    const cloud=process.env.CLOUDINARY_CLOUD_NAME;
    if(!cloud||!url||new URL(url).pathname.split('/')[1]!==cloud)throw Error();
    const uploaded=await upload(bytes,id);
    if(guestImages({item_id:who.id,cover:uploaded.secure_url}).image!==url)throw Error();
    // Una referencia nueva evita sobreescribir la foto anterior y su caché.
    // La versión se verifica de nuevo dentro de la transacción.
    return reply(200,await savePhoto(db,who.id,version,slot,id));
  }catch(e){return failure(e)}
}
