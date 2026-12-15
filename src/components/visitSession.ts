// Las claves locales separan selecciones. El servidor sigue validando el enlace.
export interface ProspectoData {
  id: number;
  nombre: string;
  email: string;
  telefono: string;
  cuit: string;
  negocio: string;
}

type Access = {isChatbot: boolean; prospecto: ProspectoData; redirectTo: string};
export type Visit = {isChatbot: boolean; prospecto: ProspectoData; cartKey: string; session: string};
const keys = ['prospecto_mode', 'chatbot_mode', 'prospecto_data', 'prospecto_token', 'prospecto_session'];
const validSession = (value: string | null): value is string => !!value && /^[a-f0-9]{32}$/.test(value);

export function parseAccess(value: unknown): Access | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const person = data.prospecto as ProspectoData | undefined;
  if (data.success !== true || typeof data.isChatbot !== 'boolean' || !person ||
      !Number.isSafeInteger(person.id) || (data.isChatbot ? person.id !== 0 : person.id <= 0)) return null;
  const redirectTo = data.redirectTo ?? '/public';
  if (redirectTo !== '/public' && !(data.isChatbot && redirectTo === '/public/sub-dolar-club')) return null;
  return {isChatbot: data.isChatbot, prospecto: person, redirectTo};
}

export function closeClient(store: Storage, cookies: Pick<Document, 'cookie'>) {
  store.removeItem('user');
  for (const key of ['auth_user', 'auth_token']) cookies.cookie = key + '=; path=/; Max-Age=0';
}

export function clearVisit(store: Storage) {
  for (const key of keys) store.removeItem(key);
  store.removeItem('prospecto_cart'); // Marcador histórico, nunca se usó como selección.
}

export function startVisit(store: Storage, cookies: Pick<Document, 'cookie'>, access: Access, token: string, session: string) {
  if (!token || !validSession(session)) throw new Error('Acceso incompleto');
  const previous = keys.map(key => [key, store.getItem(key)] as const);
  try {
    store.setItem('prospecto_data', JSON.stringify(access.prospecto));
    store.setItem('prospecto_token', token);
    store.setItem('prospecto_mode', String(!access.isChatbot));
    store.setItem('chatbot_mode', String(access.isChatbot));
    store.setItem('prospecto_session', session);
  } catch (error) {
    // Un fallo de escritura no debe cerrar la cuenta que aún estaba activa.
    for (const [key, value] of previous) if (value === null) store.removeItem(key);
    for (const [key, value] of previous) if (value !== null && store.getItem(key) !== value) store.setItem(key, value);
    throw error;
  }
  closeClient(store, cookies);
}

// null = sin visita. Un estado incompleto nunca deriva al carrito de la cuenta anterior.
export function currentVisit(store: Storage): Visit | null | 'blocked' {
  try {
    const isChatbot = store.getItem('chatbot_mode') === 'true';
    const isProspect = store.getItem('prospecto_mode') === 'true';
    if (!isChatbot && !isProspect) return null;
    if (isChatbot === isProspect || store.getItem('user') || !store.getItem('prospecto_token')) return 'blocked';
    const session = store.getItem('prospecto_session');
    if (!validSession(session)) return 'blocked';
    const prospecto = JSON.parse(store.getItem('prospecto_data') || 'null');
    const access = parseAccess({success: true, isChatbot, prospecto});
    if (!access) return 'blocked';
    // En consulta todas las respuestas tienen id 0. Cada acceso empieza separado.
    const cartKey = 'cpf:visita:' + (isChatbot ? 'consulta:' + session : 'prospecto:' + prospecto.id);
    return {isChatbot, prospecto, cartKey, session};
  } catch { return 'blocked'; }
}

export function sameVisit(initial: Visit | null, store: Storage) {
  const current = currentVisit(store);
  return current !== 'blocked' && initial?.session === current?.session && initial?.cartKey === current?.cartKey;
}
