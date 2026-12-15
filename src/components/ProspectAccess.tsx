'use client';

import {useEffect, useState} from 'react';
import {forgetReference} from './cartReference';
import {parseAccess, startVisit} from './visitSession';

export default function ProspectAccess({token}: {token: string | null}) {
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function enter() {
      if (!token) return setError('El enlace está incompleto.');
      try {
        const store = window.localStorage;
        const user = store.getItem('user');
        const session = store.getItem('prospecto_session');
        const response = await fetch('/api/prospectos/validate-token', {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({token}), cache: 'no-store', referrerPolicy: 'no-referrer', signal,
        });
        const access = response.ok ? parseAccess(await response.json()) : null;
        if (signal.aborted) return;
        if (!access) return setError('El enlace venció o no es válido. Pedí uno nuevo por WhatsApp.');
        if (user !== store.getItem('user') || session !== store.getItem('prospecto_session')) {
          return setError('La sesión cambió en otra pestaña. Volvé a abrir el enlace.');
        }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
        forgetReference(window.sessionStorage);
        startVisit(store, document, access, token, id);
        window.location.replace(access.redirectTo);
      } catch {
        if (!signal.aborted) setError('No pudimos abrir el enlace. Revisá la conexión y volvé a intentarlo.');
      }
    }
    queueMicrotask(() => { if (!signal.aborted) void enter(); });
    return () => controller.abort();
  }, [token]);

  return <main className="min-h-screen grid place-items-center bg-gray-50 p-6">
    <section className="w-full max-w-md rounded-xl bg-white p-8 shadow-sm text-center text-gray-800">
      <h1 className="text-xl font-semibold">{error ? 'No pudimos abrir la tienda' : 'Validando acceso…'}</h1>
      {error ? <>
        <p role="alert" className="my-4">{error}</p>
        <a href="/" className="font-semibold text-orange-800 underline">Ir al inicio</a>
      </> : <p role="status" className="pt-3">Estamos preparando tu visita.</p>}
    </section>
  </main>;
}
