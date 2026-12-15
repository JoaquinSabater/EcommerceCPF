import type {ReactNode} from 'react';
import {ExchangeProvider} from './GuestMoney';

export const dynamic='force-dynamic';

export default function GuestLayout({children}:{children:ReactNode}){
  const active=process.env.NEXT_PUBLIC_GUEST_ARS_V161==='1'&&process.env.GUEST_ARS_V161==='1'
    &&process.env.GUEST_SHOW_PRICES==='1';
  return <ExchangeProvider active={active}>{children}</ExchangeProvider>;
}
