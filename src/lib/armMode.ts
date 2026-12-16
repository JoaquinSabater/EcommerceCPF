// 1.5.7 · Modos mutuamente excluyentes. El identificador nunca viene de la solicitud.
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';
type DB=Pick<Pool,'execute'>;
function reject():never{throw Object.assign(new Error('ACCOUNT'),{code:'ACCOUNT'})}
export function armSeller():number|null{
  const env=process.env;
  const empty=env.GUEST_ARM_WITHOUT_SELLER_V156??'0';
  const technical=env.GUEST_ARM_TECHNICAL_V157??'0';
  const raw=env.GUEST_ARM_SELLER_ID_V157;
  if(env.GUEST_ARM_V156!=='1')reject();
  if(empty==='1'&&technical==='0'&&raw===undefined)return null;
  if(empty!=='0'||technical!=='1'||!raw||!/^[1-9][0-9]*$/.test(raw)||
      !Number.isSafeInteger(Number(raw))||String(Number(raw))!==raw)reject();
  return Number(raw);
}
export async function verifiedArmSeller(db:DB):Promise<number|null>{
  const seller=armSeller();
  if(seller===null)return null;
  await requireGuestLab(db);
  // 1.6.7 · La visibilidad en informes y las comisiones se resuelven aparte.
  // La identidad activa es única y debe coincidir con la reserva y la configuración.
  const [rows]=await db.execute<RowDataPacket[]>(
    'SELECT t.vendedor_id FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id '+
    'WHERE t.id=1 AND t.activo=1 AND CAST(CONVERT(v.nombre USING utf8mb4) AS BINARY)=CAST(CONVERT(\'ARM – Captación Digital\' USING utf8mb4) AS BINARY) AND t.vendedor_id=? '+
    'AND NOT EXISTS (SELECT 1 FROM vendedores otro WHERE otro.nombre=v.nombre AND otro.id<>v.id FOR SHARE) FOR SHARE',[seller]);
  if(rows.length!==1||Number(rows[0].vendedor_id)!==seller)reject();
  return seller;
}

// La opción de cuentas se habilita en los dos extremos o queda cerrada.
export const accountEnabled=()=>process.env.GUEST_ACCOUNT_V165==='1'&&process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1';
export function accountReceipts(){
  if((process.env.GUEST_ACCOUNT_V165==='1')!==(process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1'))reject();
  return accountEnabled();
}
export async function checkAccountSeller(db:DB,flags:{[key:string]:unknown}){
  const modern=accountReceipts();
  if(flags.tecnico===1){
    if(!modern||flags.recompra_verificada!==1||Number(flags.vendedor_id)!==await verifiedArmSeller(db))reject();
  }else if(flags.tecnico!==0||String(flags.vendedor_id)===process.env.GUEST_ARM_SELLER_ID_V157)reject();
}

// Una actualización de la tienda no debe abrir una segunda vía para el
// mismo carrito. En una base ya migrada se cierra la vía de cuentas anterior.
export async function conflictingLedger(db:DB,cart:string,lock=false){
  if(accountReceipts()){
    const [legacy]=await db.execute<RowDataPacket[]>(
      'SELECT 1 FROM carrito_invitado_acuses WHERE cart_id=UNHEX(?)'+(lock?' FOR SHARE':''),[cart]);
    return legacy.length!==0;
  }
  const [installed]=await db.execute<RowDataPacket[]>(
    "SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='carrito_recompra_acuses'");
  return installed.length!==0;
}
