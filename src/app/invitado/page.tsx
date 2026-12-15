import {notFound} from 'next/navigation';
import GuestShop from './GuestShop';

export const dynamic='force-dynamic';
export const metadata={title:'Carrito mayorista | Cellphonefree', robots:{index:false,follow:false}};
export default function GuestPage() {
  if(process.env.NEXT_PUBLIC_GUEST_CART!=='1'||process.env.GUEST_CART_ENABLED!=='1') notFound();
  return <GuestShop smart={process.env.GUEST_SEARCH_V151==='1'} compare={process.env.GUEST_CATALOG_V154==='1'}/>;
}
