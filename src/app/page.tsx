'use client';

import { useEffect, useState } from "react";
import { useAuth } from '@/hooks/useAuth'; // ✅ AGREGAR IMPORT
import { LoginResponse } from '@/types/types';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { EyeIcon, EyeSlashIcon, ExclamationTriangleIcon} from '@heroicons/react/24/outline';
import { confirmDialog } from '@/lib/swal';
import { guestSignupLink } from '@/lib/guestSignup';
import { captureReference, destinationAfterLogin, forgetReference, reviewPath, verifiedClient } from '@/components/cartReference';
export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const { login } = useAuth(); // ✅ USAR EL HOOK
  const [cuil, setCuil] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [clienteDeshabilitado, setClienteDeshabilitado] = useState(false);
  const [reviewNotice, setReviewNotice] = useState('');
  const params = useSearchParams();
  const guestEnabled = process.env.NEXT_PUBLIC_GUEST_CART === '1' && !params.has('token') && !reviewNotice;
  const fromGuest = guestEnabled && params.getAll('desde').length === 1 && params.get('desde') === 'invitado';
  const signup = guestSignupLink(fromGuest, process.env.NEXT_PUBLIC_GUEST_SIGNUP_PHONE);
  const setupPath = fromGuest ? '/auth/set-password?desde=invitado' : '/auth/set-password';

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_CART_PILOT !== '1') return;
    let check: AbortController | undefined;
    async function capture() {
      const hash = window.location.hash;
      if (!hash.startsWith('#pedido=')) return;
      check?.abort();
      const request = new AbortController();
      check = request;
      try {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
        if (new URLSearchParams(window.location.search).has('token')) {
          forgetReference(window.sessionStorage);
          return;
        }
        if (!captureReference(window.sessionStorage, hash)) {
          setReviewNotice('El enlace no está completo. Pedí uno nuevo por WhatsApp.');
          return;
        }
        setReviewNotice('Iniciá sesión con la cuenta destinataria para revisar la propuesta de WhatsApp.');
        const scope = await verifiedClient(request.signal);
        if (!request.signal.aborted && scope) window.location.replace(reviewPath);
      } catch {
        if (!request.signal.aborted) setReviewNotice('No pudimos abrir la propuesta. Iniciá sesión y volvé a abrir el enlace.');
      }
    }
    // El fragmento se borra una sola vez incluso bajo Strict Mode.
    let active = true;
    queueMicrotask(() => { if (active) void capture(); });
    window.addEventListener('hashchange', capture);
    return () => {
      active = false;
      check?.abort();
      window.removeEventListener('hashchange', capture);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setClienteDeshabilitado(false);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ cuil, password }),
      });

      const data: LoginResponse = await response.json();

      if (response.ok && data.success) {
        // ✅ CORREGIDO: Pasar token JWT del servidor a la función login
        if (data.cliente && data.token) {
          login(data.cliente, data.token); // ✅ Pasar el token JWT real
        } else if (data.cliente) {
          login(data.cliente); // Fallback sin token (no debería pasar)
          console.warn('Login succeeded but no token returned from API');
        } else {
          console.warn('Login succeeded but no cliente returned from API');
        }
        
        // ✅ MANEJAR CONFIGURACIÓN DE CONTRASEÑA ANTES DE REDIRIGIR
        if (data.requiresPasswordSetup) {
          const wantsToSetPassword = await confirmDialog({
            title: 'Configurar contrasena',
            text: 'Por seguridad, te gustaria configurar una contrasena ahora? Puedes hacerlo despues desde tu perfil.',
            confirmButtonText: 'Si, configurar',
            cancelButtonText: 'Ahora no',
            icon: 'question',
          });
          
          if (wantsToSetPassword) {
            // ✅ DAR TIEMPO PARA COOKIES Y REDIRIGIR
            setTimeout(() => {
              window.location.href = setupPath;
            }, 200);
            return;
          }
        }
        
        // ✅ DAR TIEMPO PARA COOKIES Y REDIRIGIR CON RECARGA COMPLETA
        setTimeout(() => {
          let destination = '/public';
          if (process.env.NEXT_PUBLIC_CART_PILOT === '1') {
            try { destination = destinationAfterLogin(window.sessionStorage); } catch { /* ingreso normal */ }
          }
          // Los pedidos de WhatsApp conservan prioridad. Nunca usar una URL
          // enviada por el navegador como destino de inicio de sesión.
          window.location.href = fromGuest && destination !== reviewPath
            ? '/invitado?revisar=1' : destination;
        }, 200);
        
      } else {
        setError(data.message || 'Error al iniciar sesión');
        
        if (data.disabled) {
          setClienteDeshabilitado(true);
        }
      }
    } catch (error) {
      setError('Error al iniciar sesión');
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  // Mostrar estado especial si cliente está deshabilitado
  if (clienteDeshabilitado) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-lg shadow-md w-full max-w-md text-center">
          <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-yellow-100 mb-4">
            <ExclamationTriangleIcon className="h-6 w-6 text-yellow-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-4">Cuenta no habilitada</h2>
          <p className="text-gray-600 mb-6">
            {guestEnabled
              ? 'Podés seguir armando el carrito. Para confirmar el pedido, solicitá la habilitación por WhatsApp.'
              : 'Tu cuenta aún no está habilitada para usar el carrito de compras. Por favor, contacta a tu vendedor para solicitar la activación.'}
          </p>
          {guestEnabled && <a className="mb-4 block font-semibold text-orange-800 underline" href="/invitado">
            {fromGuest ? 'Volver a mi carrito' : 'Armar carrito como invitado'}
          </a>}
          <button 
            onClick={() => {
              setClienteDeshabilitado(false);
              setError('');
              setCuil('');
              setPassword('');
            }}
            className="w-full text-gray-600 hover:text-gray-800 py-2 px-4 rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors"
          >
            Intentar con otro CUIL
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white p-8 rounded shadow-md flex flex-col gap-4 w-full max-w-sm"
      >
        <h1 className="text-2xl font-bold text-center">{fromGuest ? 'Ingresá para revisar tu pedido' : 'Iniciar sesión'}</h1>
        
        {reviewNotice && <p role="status" className="text-sm text-slate-700">{reviewNotice}</p>}

        {/* Campo CUIL */}
        <input
          type="text"
          placeholder="CUIT/CUIL (ej: 20123456789)"
          value={cuil}
          onChange={e => setCuil(e.target.value)}
          className="border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
          required
        />

        {/* Campo Contraseña */}
        <div className="relative">
          <input
            type={showPassword ? "text" : "password"}
            placeholder="Contraseña"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full border rounded px-3 py-2 pr-10 focus:outline-none focus:ring-2 focus:ring-orange-500"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 hover:text-gray-700"
          >
            {showPassword ? (
                  <EyeSlashIcon className="h-5 w-5" />
                ) : (
                  <EyeIcon className="h-5 w-5" />
                )}
          </button>
        </div>

        <div className="text-xs text-gray-600 text-center">
          {guestEnabled
            ? 'Podés armar tu carrito sin iniciar sesión. Solo necesitás una cuenta habilitada para confirmar el pedido.'
            : 'Solo clientes habilitados pueden acceder al carrito'}
        </div>

        {fromGuest && <p className="text-center text-sm text-gray-700">
          ¿Todavía no tenés cuenta?{' '}
          {signup ? (
            <a {...signup} className="block my-2 rounded border border-emerald-700 px-3 py-3 font-semibold text-emerald-800 hover:bg-emerald-50">
              Pedí el alta por WhatsApp<span className="sr-only"> (se abre aparte)</span>
            </a>
          ) : 'Pedí el alta por WhatsApp. '}
          Conservá esta pestaña abierta para retomar tu carrito.
        </p>}

        {error && (
          <div className="text-red-600 text-sm text-center">{error}</div>
        )}

        <button
          type="submit"
          disabled={loading}
          className={"text-white rounded py-2 font-semibold hover:bg-orange-700 transition disabled:opacity-50"} style={{ backgroundColor: '#ea580c' }}
        >
          {loading ? 'Verificando...' : 'Entrar'}
        </button>

        {guestEnabled && <a
          href="/invitado"
          className="rounded border border-orange-700 px-3 py-2 text-center font-semibold text-orange-800 hover:bg-orange-50"
        >
          {fromGuest ? 'Volver a mi carrito' : 'Armar carrito como invitado'}
        </a>}

        {/* Enlaces */}
        <div className="flex flex-col gap-2 text-sm text-center">
          <Link 
            href="/auth/forgot-password" 
            className="text-orange-600 hover:text-orange-700 hover:underline"
          >
            ¿Olvidaste tu contraseña?
          </Link>
          <Link 
            href={setupPath}
            className="text-blue-600 hover:text-blue-700 hover:underline"
          >
            Configurar contraseña
          </Link>
        </div>
        
        <a
          href="https://youtube.com/shorts/gOiy1cYxWaI?feature=share"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-center text-orange-700 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 hover:bg-orange-100 transition-colors"
        >
          Ver tutorial para ingresar por primera vez
        </a>
      </form>
    </div>
  );
}
