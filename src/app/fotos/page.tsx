import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PhotoWorkspace from './PhotoWorkspace';

export const metadata: Metadata = {
  title: 'Gestión de fotos | Cellphonefree',
  robots: { index: false, follow: false },
  referrer: 'no-referrer'
};

export default function PhotosPage() {
  if (process.env.NEXT_PUBLIC_PHOTOS_STAFF_V169 !== '1' ||
      process.env.NEXT_PUBLIC_ADMIN_PHOTOS_V167 !== '1') notFound();
  return <PhotoWorkspace />;
}
