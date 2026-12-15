import {notFound} from 'next/navigation';
import Selection from './Selection';

export const dynamic='force-dynamic';
export const metadata={
  title:'Tu selección por WhatsApp | Cellphonefree',
  robots:{index:false, follow:false},
  referrer:'no-referrer' as const
};

export default function SelectionPage(){
  if(process.env.GUEST_WHATSAPP_V155!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1'||
      process.env.GUEST_CART_ENABLED!=='1') notFound();
  return <Selection/>;
}
