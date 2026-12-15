import type {NextRequest} from 'next/server';
import {verifyAuth} from '@/lib/auth';
import {db} from '@/data/mysql';
import {createCartStore} from './cartStore';
import {pilotConfig, privateResult, internalCart} from './cartPilot';
import {issueCartLink, readCartLink} from './cartLink';
import {resolveCartDraft} from './resolveCartDraft';
import {cartReviewHandler} from './cartReviewTransport';
import {createHash} from 'node:crypto';

export async function cartApplication(req:NextRequest, operation:'sesion'|'revisar'|'interno'){
  try {
    const config=pilotConfig(process.env);
    if(!config || req.url !== config.origin + '/api/carrito/' + operation) return privateResult();
    const store=createCartStore(db);
    const deps={repository:store.repository,loadCatalog:store.loadCatalog,resolveCartDraft};
    if(operation==='interno') return internalCart(req,config,{
      account:store.loadAccount, revoke:store.revoke,
      issue:(approval,user)=>issueCartLink(approval,user,deps),
    });
    const authenticate=async()=>{
      if(req.cookies.has('prospecto_token'))return null;
      const auth=verifyAuth(req);
      if(!auth.authenticated || !auth.user || !config.allowed.has(auth.user.id)) return null;
      const account=await store.loadAccount(auth.user.id);
      return account?.role==='cliente' && account.enabled && account.subject==='cliente:'+auth.user.id ? account:null;
    };
    if(operation==='sesion'){
      const account=await authenticate();
      return account ? privateResult({scope:account.subject}) : privateResult();
    }
    return await cartReviewHandler({authenticate,read:async(ref,user)=>{
      const draft=await readCartLink(ref,user,deps);
      const total=draft.items.reduce((sum,item,i)=>sum+item.cantidad*Math.round(draft.articulos[i].precio_venta*100),0);
      if(!Number.isSafeInteger(total) || total<config.minimumCents) throw Error();
      return {...draft,cartDraftReadOnly:!config.allowCheckout,cartDraftId:createHash('sha256').update(ref).digest('hex')};
    }},config.origin)(req);
  } catch {return privateResult();}
}
