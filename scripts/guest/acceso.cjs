'use strict';
// Pruebas de navegación con solicitudes Next locales y navegador simulado.
// No inicia servidor, no carga variables de la tienda ni llama a cuentas reales.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { compileFunction } = require('node:vm');
const { createRequire } = require('node:module');
const shop = path.resolve(__dirname, '../..');
const fromShop = createRequire(path.join(shop, 'package.json'));
const ts = fromShop('typescript');
const server = fromShop('next/server');
const env = { NODE_ENV: 'production', NEXT_PUBLIC_CART_PILOT: '1' };
const base = 'https://tienda.invalid';
const modules = { 'next/server': server };
const quiet = { log() {}, warn() {}, error() {} };
const browser = {};
function load(file) {
  const code = ts.transpileModule(fs.readFileSync(path.join(shop, file), 'utf8'), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  const local = name => {
    if (Object.hasOwn(modules, name)) return modules[name];
    throw Error('Módulo inesperado ' + name);
  };
  compileFunction(code, ['exports', 'require', 'process', 'console', 'window', 'document',
    'fetch', 'setTimeout', 'localStorage'], { filename: file })(exports, local, { env }, quiet, browser,
      browser.document, (...args) => browser.fetch(...args), fn => fn(), browser.localStorage);
  return exports;
}
function flags(front, back) {
  env.NEXT_PUBLIC_GUEST_CART = front;
  env.GUEST_CART_ENABLED = back;
}
const root = modules['../middleware'] = load('middleware.ts');
const active = load('src/middleware.ts');
assert.deepEqual(active.config.matcher, ['/invitado', '/invitado/seleccion', '/api/invitado/seleccion',
  '/api/invitado/arm', '/api/invitado/productos', '/api/invitado/catalogos',
  '/api/invitado/cotizacion', '/invitado/activar', '/api/invitado/activar', '/api/invitado/cuenta', '/api/invitado/revisar', '/api/invitado/confirmar',
  '/fotos','/api/fotos/:path*',{source:'/:path*',has:[{type:'cookie',key:'__Host-cpf-fotos169'}]}]);
function request(url, method = 'GET', cookie = '') {
  const req = new server.NextRequest(base + url, { method, headers: { cookie, 'user-agent': 'QA local' } });
  const handler = active.config.matcher.includes(req.nextUrl.pathname) ? active : root;
  return handler.middleware(req);
}
function through(response) {
  assert.equal(response.headers.get('x-middleware-next'), '1');
}
function redirect(response, to) {
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), base + to);
}
async function http() {
  const auth = 'auth_user=ficticio; auth_token=ficticio';
  for (const [front, back] of [['0', '0'], ['1', '0'], ['0', '1'], ['1', 'true']]) {
    flags(front, back);
    redirect(request('/public'), '/');
    redirect(request('/invitado'), '/');
    assert.equal(request('/api/invitado/productos').status, 404);
    assert.equal(request('/api/invitado/confirmar', 'POST', auth).status, 404);
  }
  for (const route of ['/invitado/seleccion','/api/invitado/seleccion','/api/invitado/arm']) {
    const method=route.startsWith('/api')?'POST':'GET';
    for (const [front,back,wa] of [['1','1','0'],['0','1','1'],['1','0','1']]) {
      flags(front,back);env.GUEST_WHATSAPP_V155=wa;
      assert.equal(request(route,method,auth).status,404);
    }
    flags('1','1');env.GUEST_WHATSAPP_V155='1';
    const entry=request(route,method);
    through(entry);
    assert.match(entry.headers.get('cache-control'), /no-store/);
    assert.equal(entry.headers.get('referrer-policy'),'no-referrer');
    assert.equal(request(route,method==='GET'?'POST':'GET').status,405);
  }
  const masters='/api/invitado/catalogos';
  const fx='/api/invitado/cotizacion';
  const controls=['NEXT_PUBLIC_GUEST_CART','GUEST_CART_ENABLED','GUEST_SHOW_PRICES','GUEST_ARS_V161','NEXT_PUBLIC_GUEST_ARS_V161'];
  for(const name of controls)env[name]='1';
  through(request(fx));
  for(const method of ['POST','PUT','DELETE','HEAD'])assert.equal(request(fx,method).status,405);
  for(const name of controls){
    env[name]='0';
    assert.equal(request(fx).status,404);
    env[name]='1';
  }
  for(const name of controls.slice(2))delete env[name];
  console.log('PASS · La referencia general exige precios públicos y activación explícita. Solo lectura.');
  for(const [route,method] of [['/invitado/activar','GET'],['/api/invitado/activar','POST']]){
    env.GUEST_NOTICES_V163=env.NEXT_PUBLIC_GUEST_NOTICES_V163='1';
    const active=request(route,method);
    through(active);
    assert.match(active.headers.get('cache-control'),/no-store/);
    assert.equal(active.headers.get('referrer-policy'),'no-referrer');
    assert.equal(request(route+'?extra=test',method).status,404);
    assert.equal(request(route,method==='POST'?'GET':'POST').status,405);
    for(const key of ['GUEST_NOTICES_V163','NEXT_PUBLIC_GUEST_NOTICES_V163','NEXT_PUBLIC_GUEST_CART','GUEST_CART_ENABLED']){
      env[key]='0';assert.equal(request(route,method).status,404);env[key]='1';
    }
    delete env.GUEST_NOTICES_V163;
    delete env.NEXT_PUBLIC_GUEST_NOTICES_V163;
  }
  console.log('PASS · Acceso a primera compra desactivado por defecto, sin parámetros en la URL ni caché.');
  for(const [front,back,profile,pending,wa] of [['1','1','0','1','1'],['1','1','1','0','1'],['1','1','1','1','0'],['0','1','1','1','1'],['1','0','1','1','1']]){
    flags(front,back);
    Object.assign(env,{GUEST_WHATSAPP_V155:wa,GUEST_PROFILE_V1510:profile,GUEST_PENDING_V158:pending});
    assert.equal(request(masters,'GET',auth).status,404);
  }
  flags('1','1');
  through(request(masters+'?provincia_id=101'));
  for(const method of ['POST','PUT','DELETE','HEAD'])assert.equal(request(masters,method).status,405);
  delete env.GUEST_PENDING_V158;
  delete env.GUEST_PROFILE_V1510;
  delete env.GUEST_WHATSAPP_V155;
  console.log('PASS · La consulta de padrones requiere activación y sólo acepta GET.');
  console.log('PASS · Las tres rutas de selección exigen activación explícita y el método previsto.');
  flags('1', '1');
  for (const page of ['/public', '/public/carrito']) {
    redirect(request(page), '/invitado');
    redirect(request(page, 'HEAD'), '/invitado');
    through(request(page, 'GET', auth));
    redirect(request(page + '?token=prueba&otro=omitir'), '/?token=prueba');
    redirect(request(page, 'GET', 'prospecto_token=prueba'), '/');
    redirect(request(page, 'GET', 'auth_user=parcial'), '/');
  }
  through(request('/invitado'));
  through(request('/invitado?revisar=1', 'HEAD'));
  assert.equal(request('/invitado', 'POST').status, 405);
  through(request('/api/invitado/productos?after=TEST0001'));
  for (const route of ['/api/invitado/revisar', '/api/invitado/confirmar']) {
    for (const cookie of ['', 'auth_user=parcial', 'auth_token=parcial', 'prospecto_token=ficticio']) {
      const result = request(route, 'POST', cookie);
      assert.equal(result.status, 401);
      assert.match(result.headers.get('cache-control'), /no-store/);
      assert.deepEqual(await result.json(), { code: 'LOGIN' });
    }
    through(request(route, 'POST', auth));
    assert.equal(request(route).status, 404);
  }
  for (const route of ['/api/invitado/test', '/api/invitado/productos/extra', '/api/pedidos-preliminares']) {
    assert.equal(request(route).status, 404);
  }
  assert.equal(request('/api/invitado/productos', 'POST').status, 404);
  for (const route of ['/invitado/extra', '/invitado2', '/public/fundas', '/public/revisar-pedido']) {
    redirect(request(route), '/');
  }
}

function storage() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null, setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key), clear: () => map.clear(),
  };
}
const tab = browser.sessionStorage = storage();
const store = browser.localStorage = storage();
browser.document = { cookie: '' };
browser.history = { replaceState() { browser.location.hash = ''; } };
browser.addEventListener = browser.removeEventListener = () => {};
const router = { push: href => { browser.location.href = href; } };
let states, index, loginResponse, setup, account, visit, effects;
function open(url) {
  const u = new URL(url, base);
  browser.location = { href: url, search: u.search, pathname: u.pathname, hash: u.hash,
    replace(href) { this.href = href; } };
  browser.document.cookie = '';
  browser.fetch = async api => {
    assert.ok(['/api/auth/login', '/api/auth/set-password'].includes(api));
    return { ok: !!loginResponse.success, json: async () => loginResponse };
  };
  states = [];
  loginResponse = { success: true, cliente: { id: 1 }, token: 'ficticio' };
  setup = false;
  account = { login() {}, loading: false, user: null };
  visit = {};
}
function render(component, props = { children: 'tienda' }) {
  index = 0;
  effects = [];
  const result = component(props);
  for (const effect of effects) effect();
  return result;
}
function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) { const found = find(child, predicate); if (found) return found; }
    return null;
  }
  if (predicate(node)) return node;
  return find(node.props?.children, predicate);
}
const href = (node, url) => find(node, child => child.props?.href === url);
const submit = async node => {
  const form = find(node, child => child.type === 'form');
  assert.ok(form);
  await form.props.onSubmit({ preventDefault() {} });
};
const jsx = (type, props) => ({ type, props });
modules['react/jsx-runtime'] = { jsx, jsxs: jsx, Fragment: 'fragment' };
modules.react = {
  useState(value) {
    const n = index++;
    if (!(n in states)) states[n] = value;
    return [states[n], next => { states[n] = typeof next === 'function' ? next(states[n]) : next; }];
  },
  useEffect(fn) { effects.push(fn); }, useMemo(fn) { return fn(); }, createContext() { return {}; },
};
modules['next/navigation'] = {
  usePathname: () => browser.location.pathname, useSearchParams: () => new URLSearchParams(browser.location.search),
  useRouter: () => router,
};
modules['next/link'] = { default: 'link' };
modules['@heroicons/react/24/outline'] = {};
modules['@/lib/swal'] = { confirmDialog: async () => setup };
modules['@/hooks/useAuth'] = { useAuth: () => account };
modules['@/hooks/useProspectoMode'] = { useProspectoMode: () => visit };
modules['./ProspectAccess'] = { default: 'visit' };
modules['@/components/CartContext'] = { CartProvider: 'ordinary' };
const links = modules['./cartReference'] = modules['@/components/cartReference'] = load('src/components/cartReference.ts');
modules['./visitSession'] = modules['@/components/visitSession'] = load('src/components/visitSession.ts');
const Guard = load('src/components/RouteGuard.tsx').default;
const Pilot = load('src/components/CartPilotProvider.tsx').default;
modules['@/lib/guestSignup']=load('src/lib/guestSignup.ts');
const Login = load('src/app/page.tsx').default;
const Password = load('src/app/auth/set-password/page.tsx').default;
const { useAuth } = load('src/hooks/useAuth.ts');
function resolveGuard() {
  const entry = render(Guard);
  if (typeof entry.type !== 'function') return entry;
  return render(entry.type, entry.props);
}

async function client() {
  flags('1', '1');
  tab.setItem('seleccion-simulada', 'TEST0001');
  store.setItem('ecommerce_cart', 'carrito normal');
  for (const url of ['/public', '/public/carrito']) {
    open(url);
    render(useAuth);
    assert.equal(browser.location.href, url);
    open(url);
    resolveGuard();
    assert.equal(browser.location.href, '/invitado');
    open(url + '?token=ficticio');
    assert.equal(resolveGuard().type, 'visit');
    open(url);
    browser.document.cookie = 'prospecto_token=ficticio';
    resolveGuard();
    assert.notEqual(browser.location.href, '/invitado');
    open(url);
    visit = { isProspectoMode: true, prospectoData: { id: 1 } };
    assert.equal(resolveGuard().props.children, 'tienda');
    assert.equal(browser.location.href, url);
    open(url);
    account.user = { id: 3 };
    assert.equal(resolveGuard().props.children, 'tienda');
    assert.equal(browser.location.href, url);
  }
  open('/invitado');
  resolveGuard();
  assert.equal(resolveGuard().props.children, 'tienda');
  assert.equal(render(Pilot).type, 'fragment');
  open('/invitado/extra');
  resolveGuard();
  assert.equal(browser.location.href, '/');
  assert.equal(render(Pilot).type, 'ordinary');
  open('/invitado?token=ficticio');
  assert.equal(resolveGuard().type, 'visit');
  for (const url of ['/public', '/public/carrito', '/invitado']) {
    open(url + '#pedido=prueba');
    resolveGuard();
    assert.equal(browser.location.href, '/#pedido=prueba');
  }

  open('/');
  assert.ok(href(render(Login), '/invitado'));
  await submit(render(Login));
  assert.equal(browser.location.href, '/public');
  open('/?desde=invitado');
  assert.ok(href(render(Login), '/auth/set-password?desde=invitado'));
  await submit(render(Login));
  assert.equal(browser.location.href, '/invitado?revisar=1');
  open('/?desde=invitado');
  loginResponse.requiresPasswordSetup = true;
  setup = true;
  await submit(render(Login));
  assert.equal(browser.location.href, '/auth/set-password?desde=invitado');
  open(browser.location.href);
  const form = render(Password);
  assert.ok(href(form, '/?desde=invitado'));
  for (const id of ['newPassword', 'confirmPassword']) {
    find(form, child => child.props?.id === id).props.onChange({ target: { value: 'sintetico' } });
  }
  await submit(render(Password));
  assert.equal(browser.location.href, '/?desde=invitado');
  open('/?desde=invitado');
  loginResponse = { success: false, disabled: true };
  await submit(render(Login));
  assert.ok(href(render(Login), '/invitado'));
  assert.equal(browser.location.href, '/?desde=invitado');
  for (const url of ['/?desde=https://externo.invalid', '/?desde=invitado&desde=otro', '/?token=ficticio&desde=invitado']) {
    open(url);
    await submit(render(Login));
    assert.equal(browser.location.href, '/public');
  }
  open('/?desde=invitado#pedido=' + 'A'.repeat(43));
  const linked = render(Login);
  await Promise.resolve();
  assert.equal(links.destinationAfterLogin(tab), links.reviewPath);
  await submit(linked);
  assert.equal(browser.location.href, links.reviewPath);
  links.forgetReference(tab);
  flags('0', '0');
  open('/?desde=invitado');
  assert.ok(!href(render(Login), '/invitado'));
  await submit(render(Login));
  assert.equal(browser.location.href, '/public');
  open('/public');
  render(useAuth);
  assert.equal(browser.location.href, '/');
  assert.equal(tab.getItem('seleccion-simulada'), 'TEST0001');
  assert.equal(store.getItem('ecommerce_cart'), 'carrito normal');
}

(async () => {
  await http();
  await client();
  console.log('OK · Middleware Next, banderas, rutas exactas, cuentas y visitas, enlaces, retorno de login y contraseña.');
})().catch(error => { console.error(error); process.exitCode = 1; });
