'use client';

import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, ChevronRight, LogOut, Search } from 'lucide-react';
import AdminPhotos167 from '@/components/AdminComponents/AdminPhotos167';
import styles from './workspace.module.css';

type Item = { id: number; nombre: string };
type Screen = 'checking' | 'unavailable' | 'login' | 'activate' | 'workspace' | 'logoutFailed';
const shared: RequestInit = { cache: 'no-store', credentials: 'same-origin', mode: 'same-origin', redirect: 'error' };
const expired = 'La sesión venció o el acceso ya no está disponible. Ingresá de nuevo para consultar las fotos.';
const validItem = (v: Partial<Item>) => v && Number.isSafeInteger(v.id) && Number(v.id) > 0 &&
  typeof v.nombre === 'string' && !!v.nombre.trim();

export default function PhotoWorkspace() {
  const [screen, show] = useState<Screen>('checking');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [results, list] = useState<{ items: Item[]; more: boolean } | null>(null);
  const [current, select] = useState<Item | null>(null);
  const pending = useRef<AbortController | null>(null);

  const forget = useCallback((next: Screen, message = '') => {
    pending.current?.abort();
    pending.current = null;
    select(null);
    list(null);
    show(next);
    wait(false);
    warn(message);
  }, []);
  const expire = useCallback(() => forget('login', expired), [forget]);

  const session = useCallback(async (body?: Record<string, string>) => {
    if (pending.current) return;
    const signingOut = body?.action === 'logout';
    if (signingOut || !body) forget('checking');
    const controller = new AbortController();
    pending.current = controller;
    wait(true);
    warn('');
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/fotos/sesion', {
        ...shared, signal: controller.signal,
        ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      });
      const data = await response.json();
      if (pending.current !== controller) return;
      if (!body && response.status === 403) {
        forget('unavailable', 'Abrí una ventana privada para ingresar únicamente a Fotos.');
        return;
      }
      if (!response.ok && body && !signingOut && response.status < 500 && response.status !== 404) {
        warn(response.status === 429 ? 'Demasiados intentos. Probá de nuevo más tarde.' :
          body.action === 'activate' ? 'Revisá los datos o pedí un código nuevo a Sistemas.' :
            'No pudimos iniciar sesión. Revisá tu usuario y contraseña.');
        return;
      }
      if (!response.ok || typeof data?.active !== 'boolean' || (body && data.active === signingOut)) {
        throw new Error();
      }
      forget(data.active ? 'workspace' : 'login');
    } catch {
      if (pending.current !== controller) return;
      forget(signingOut ? 'logoutFailed' : 'unavailable');
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) {
        pending.current = null;
        wait(false);
      }
    }
  }, [forget]);

  useEffect(() => {
    const reset = () => forget('checking');
    const restore = (event: PageTransitionEvent) => { if (event.persisted) void session(); };
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', restore);
    void session();
    return () => {
      window.removeEventListener('pagehide', reset);
      window.removeEventListener('pageshow', restore);
      pending.current?.abort();
      pending.current = null;
    };
  }, [forget, session]);

  const activate = screen === 'activate';
  function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const login = field('login').value.trim().toLowerCase();
    const password = field('password').value;
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)) return warn('Revisá tu nombre de usuario.');
    if (activate) {
      const code = field('code').value.trim().toLowerCase();
      if (!/^[a-f0-9]{48}$/.test(code)) return warn('Ingresá el código completo de 48 caracteres.');
      const size = new TextEncoder().encode(password).length;
      if (password.trim().length < 12) return warn('Usá al menos 12 caracteres sin contar los espacios del principio y del final.');
      if (size > 64) return warn('La contraseña es demasiado larga. Usá menos caracteres.');
      if (password !== field('repeat').value) return warn('Las contraseñas no coinciden.');
      form.reset();
      void session({ action: 'activate', login, code, password });
    } else {
      form.reset();
      void session({ action: 'login', login, password });
    }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (screen !== 'workspace' || pending.current) return;
    const query = (event.currentTarget.elements.namedItem('query') as HTMLInputElement).value.trim();
    if (query.startsWith('#') ? !/^#[1-9][0-9]{0,9}$/.test(query) : query.length < 2 || query.length > 80) {
      warn('Ingresá de 2 a 80 caracteres del nombre o el ID completo con #.');
      return;
    }
    list(null);
    warn('');
    wait(true);
    const controller = new AbortController();
    pending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/fotos/items?q=' + encodeURIComponent(query), { ...shared, signal: controller.signal });
      if (pending.current !== controller) return;
      if (response.status === 401 || response.status === 403) return expire();
      const data = await response.json();
      if (pending.current !== controller) return;
      if (!response.ok || !Array.isArray(data?.items) || !data.items.every(validItem) || typeof data.more !== 'boolean') {
        throw new Error();
      }
      list({ items: data.items, more: data.more });
    } catch {
      if (pending.current === controller) warn('No pudimos consultar los artículos. Volvé a buscar en unos segundos.');
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) {
        pending.current = null;
        wait(false);
      }
    }
  }

  const workspace = screen === 'workspace';
  return <main className={styles.shell}>
    <header className={styles.header}>
      <div className={styles.top}>
        <div className={styles.brand}><img src="/logo_orange_on_transparent.png" alt="" />cellphonefree</div>
        {workspace && <button className={styles.link} type="button" onClick={() => {
          forget('checking');
          void session({ action: 'logout' });
        }}><LogOut size={17} aria-hidden /> Cerrar sesión</button>}
      </div>
    </header>
    <section className={workspace ? styles.workspace : styles.access} aria-busy={busy}>
      <h1>Gestión de fotos</h1>
      {screen === 'checking' && <p role="status">Verificando sesión…</p>}
      {(screen === 'unavailable' || screen === 'logoutFailed') && <>
        <p role="alert">{screen === 'logoutFailed' ? 'No pudimos confirmar el cierre de sesión. Volvé a intentarlo antes de salir.' :
          error || 'No pudimos verificar tu acceso. Si el problema continúa, consultá con Sistemas.'}</p>
        <button className={styles.primary} type="button"
          onClick={() => void session(screen === 'logoutFailed' ? { action: 'logout' } : undefined)}>Reintentar</button>
      </>}
      {(screen === 'login' || activate) && <>
        <p>{activate ? 'Usá el código que te entregó Sistemas para crear tu contraseña.' : 'Ingresá con tu cuenta de fotografía.'}</p>
        <form key={screen} method="post" autoComplete="off" onSubmit={enter} className={styles.form}>
          <label>Usuario<input name="login" required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64} /></label>
          {activate && <label>Código de activación<input name="code" required type="password" autoComplete="off" maxLength={64} /></label>}
          <label>{activate ? 'Nueva contraseña' : 'Contraseña'}
            <input name="password" required type="password" autoComplete="off" maxLength={64} />
            {activate && <span>Usá al menos 12 caracteres.</span>}
          </label>
          {activate && <label>Repetí la contraseña<input name="repeat" required type="password" autoComplete="off" maxLength={64} /></label>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <button className={styles.primary} disabled={busy}>{busy ? 'Verificando…' : activate ? 'Activar e ingresar' : 'Ingresar'}
            <ArrowRight aria-hidden size={19} /></button>
          <button className={styles.link} type="button" disabled={busy} onClick={() => forget(activate ? 'login' : 'activate')}>
            {activate ? 'Volver al ingreso' : 'Activar mi cuenta'}</button>
        </form>
      </>}
      {workspace && <>
        <p>Buscá un artículo para actualizar su portada y las cuatro fotos de la galería.</p>
        <form className={styles.search} onSubmit={search} autoComplete="off">
          <label><Search size={20} aria-hidden /><input type="search" aria-label="Nombre o ID del artículo" name="query"
            placeholder="Nombre o #123" required maxLength={80} disabled={busy} onChange={() => { list(null); warn(''); }} /></label>
          <button className={styles.primary} disabled={busy}>{busy ? 'Buscando…' : 'Buscar'}</button>
        </form>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {results && <>
          <p role="status">{!results.items.length ? 'Sin resultados. Probá con otro nombre o ID.' :
            results.more ? 'Hay más coincidencias. Precisá la búsqueda si no encontrás el artículo.' :
              results.items.length === 1 ? '1 resultado' : results.items.length + ' resultados'}</p>
          <ul className={styles.results}>
            {results.items.map(item => <li key={item.id}>
              <button type="button" onClick={() => select(item)}>
                <Camera size={21} aria-hidden /><span><small>#{item.id}</small>{item.nombre}</span>
                <ChevronRight size={20} aria-hidden />
              </button>
            </li>)}
          </ul>
        </>}
        {current && <AdminPhotos167 key={current.id} item={current} onClose={() => select(null)} onStaffExpired={expire} />}
      </>}
    </section>
  </main>;
}
