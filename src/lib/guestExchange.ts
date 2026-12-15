import type {Pool,RowDataPacket} from 'mysql2/promise';

// El catálogo y las conformidades siguen expresados en centavos USD.
// recorded conserva la fecha de la cotización. checkedAt es la lectura del ERP.
export type Exchange={rateCents:number;recorded:string;checkedAt:number};
const maxRateCents=999_999_999;

function timestamp(value:unknown):number{
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value))return NaN;
  const iso=value.replace(' ','T')+'.000Z';
  const ms=Date.parse(iso);
  return Number.isFinite(ms)&&new Date(ms).toISOString()===iso?ms:NaN;
}

function validRate(cents:number){
  return Number.isSafeInteger(cents)&&cents>0&&cents<=maxRateCents;
}

export function validExchange(value:unknown,now=Date.now()):value is Exchange{
  if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isSafeInteger(now))return false;
  const {rateCents,recorded,checkedAt}=value as Exchange;
  if(!validRate(rateCents)||!Number.isSafeInteger(checkedAt)||
     checkedAt>now+5000||now-checkedAt>=300_000)return false;
  // Ventana del ARM para la lectura, no para el día en que cambió el dólar.
  const issued=timestamp(recorded);
  return Number.isFinite(issued)&&recorded>='2026-12-01'&&issued<=checkedAt+5000;
}

/** Conversión de cada importe USD original. El subtotal no usa el unitario ARS redondeado. */
export function arsCents(usdCents:number,rateCents:number):number|null{
  if(!Number.isSafeInteger(usdCents)||usdCents<0||!validRate(rateCents))return null;
  const scaled=usdCents*rateCents+50;
  return Number.isSafeInteger(scaled)?Math.floor(scaled/100):null;
}

export async function readExchange(db:Pick<Pool,'execute'>):Promise<Exchange|null>{
  try{
    // Un solo corte. Si dos cotizaciones tienen la última fecha, no elegir por azar.
    const [rows]=await db.execute<RowDataPacket[]>(
      `SELECT c.valor, DATE_FORMAT(c.fecha_creacion,'%Y-%m-%d %H:%i:%s') AS recorded,
              DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-%d %H:%i:%s') AS consulted
         FROM cotizaciones c
        WHERE c.tipo='general' AND c.fecha_creacion=(
          SELECT MAX(t.fecha_creacion) FROM cotizaciones t WHERE t.tipo='general'
        ) LIMIT 2`);
    if(rows.length!==1)return null;
    const {valor,recorded,consulted}=rows[0];
    if(typeof valor!=='string'&&typeof valor!=='number')return null;
    // MySQL puede devolver DECIMAL como texto con ceros de escala adicionales.
    const match=/^([1-9]\d{0,6})(?:\.(\d{1,2})0*)?$/.exec(String(valor));
    if(!match)return null;
    const rateCents=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
    const exchange={rateCents,recorded,checkedAt:timestamp(consulted)};
    return validExchange(exchange)?exchange:null;
  }catch{
    // Un error de lectura no impide consultar ni revisar el carrito en USD.
    return null;
  }
}
