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
  const [rows]=await db.execute<RowDataPacket[]>(
    'SELECT t.vendedor_id FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id '+
    'WHERE t.id=1 AND t.activo=1 AND v.excluir_informes=1 AND CAST(CONVERT(v.nombre USING utf8mb4) AS BINARY)=CAST(CONVERT(\'ARM – Captación Digital\' USING utf8mb4) AS BINARY) AND t.vendedor_id=? FOR SHARE',[seller]);
  if(rows.length!==1||Number(rows[0].vendedor_id)!==seller)reject();
  return seller;
}
