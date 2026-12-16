// Misma cuenta pública y mismos límites de identidad que la miniatura del catálogo.
// Solo se conserva el ID de la foto. Nunca se usa la URL original como destino.
const cloud = 'https://res.cloudinary.com/dpltz52z9/image/upload/';
export function replicaPhotos(): boolean {
  // Un par incompleto tampoco debe terminar en la cuenta habitual.
  return process.env.GUEST_REPLICA_V1610 === '1' || process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610 === '1';
}
export function guestImageRoot(): string | null {
  if (!replicaPhotos()) return cloud;
  const target = process.env.CLOUDINARY_CLOUD_NAME;
  if (process.env.GUEST_REPLICA_V1610 !== '1' || process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610 !== '1' ||
      !target || target !== process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
      !/^[a-z0-9][a-z0-9_-]{1,62}$/.test(target)) return null;
  const root = 'https://res.cloudinary.com/' + target + '/image/upload/';
  return root === cloud ? null : root;
}

const asset = /^(productos\/([1-9]\d{0,9})\/(?:portada|galeria)\/([a-zA-Z0-9_-]{4,100}))(?:\.(?:jpg|jpeg|png|webp|avif))?$/;
const promotional = /promo|oferta|precio|price|usd|liquidacion|rebaja|club|sub[_-]?dolar|menos[_-]?de[_-]?1|gratis|bonifica|descuento|(?:^|[_-])off(?:[_-]|$)/i;

function publicId(value: unknown, item: string, cloud: string): string | null {
  if (typeof value !== 'string' || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  let path = value.trim();
  if (path.startsWith(cloud)) {
    // Admitir URL de carga, versionada o previamente generada por esta galería.
    path = path.slice(cloud.length).replace(/^(?:f_jpg,q_auto,c_limit,w_(?:480|1600)\/)?(?:v\d{1,12}\/)?/, '');
  } else {
    if (value.length > 150) return null;
    if (path.startsWith('/')) path = path.slice(1);
  }
  const match = asset.exec(path);
  if (!match || match[2] !== item || promotional.test(match[3])) return null;
  return match[1];
}

function url(cloud: string, id: string, width: 480 | 1600): string {
  return cloud + 'f_jpg,q_auto,c_limit,w_' + width + '/' + id + '.jpg';
}

export function guestImages(row: Record<string, unknown>): {image: string | null; images: string[]} {
  const cloud = guestImageRoot();
  if (!cloud) return {image: null, images: []};
  const raw = row.item_id;
  if (typeof raw !== 'number' && typeof raw !== 'string' && typeof raw !== 'bigint') {
    return {image: null, images: []};
  }
  const item = String(raw);
  if (!/^[1-9]\d{0,9}$/.test(item)) return {image: null, images: []};

  // Resolver la referencia antes de quitar huecos y repetidos. El 2 siempre es foto2_url.
  const slots = [row.photo, row.photo2, row.photo3, row.photo4].map(value => publicId(value, item, cloud));
  const rawCover = row.cover;
  const cover = typeof rawCover === 'string' || typeof rawCover === 'number' ? String(rawCover).trim() : '';
  const reference = /^(?:foto)?([1-4])(?:_url)?$/i.exec(cover);
  const first = reference ? slots[Number(reference[1]) - 1] : publicId(rawCover, item, cloud);
  const ids = [...new Set([first, ...slots].filter((id): id is string => id !== null))];
  return {image: ids.length ? url(cloud, ids[0], 480) : null, images: ids.map(id => url(cloud, id, 1600))};
}
