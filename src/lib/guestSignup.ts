// Se configura únicamente el destino comercial público validado por la tienda.
// El formato por sí solo no acredita la titularidad ni la existencia de la línea.
const message = 'Hola, quisiera solicitar el alta para comprar por mayor. ¿Cómo puedo registrarme?';

export function guestSignupLink(fromGuest: boolean, phone: string | undefined) {
  if (fromGuest !== true || typeof phone !== 'string' || !/^[1-9][0-9]{7,14}$/.test(phone)) return null;
  return {
    href: 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message),
    target: '_blank',
    rel: 'noopener noreferrer',
    referrerPolicy: 'no-referrer',
  } as const;
}
