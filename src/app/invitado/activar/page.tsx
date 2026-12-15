import {notFound} from 'next/navigation';
import Access from './Access';

export const dynamic='force-dynamic';
export const metadata={
  title:'Mis pedidos | Cellphonefree',
  robots:{index:false,follow:false},
  referrer:'no-referrer' as const
};

export default function Page(){
  if(process.env.NEXT_PUBLIC_GUEST_NOTICES_V163!=='1'||process.env.GUEST_NOTICES_V163!=='1'||
    process.env.NEXT_PUBLIC_GUEST_CART!=='1'||process.env.GUEST_CART_ENABLED!=='1')notFound();
  return <Access/>;
}
