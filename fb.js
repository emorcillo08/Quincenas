/* Quincenas · versión web.
   index.html es la misma app que vive en Claude: pide sus servicios con window.claude.use('db' | 'user' | 'downloads' | 'desktop' | 'mail').
   Aquí se responden con Firebase (Authentication y Firestore) y con el navegador. Además:
   - muestra la pantalla para entrar (Google o correo y contraseña),
   - guarda los datos de cada persona en Firestore, en users/<su id>/data/<documento>, con copia en el equipo para usarla sin conexión,
   - registra el service worker (instalarla como app, abrirla sin conexión y abrir la app al tocar un aviso),
   - avisa cuando no hay internet. */
(() => {
  'use strict';
  const W = window, D = document, N = navigator;

  /* ---------- equipo ---------- */
  const ios = /iPad|iPhone|iPod/.test(N.userAgent || '') || (N.platform === 'MacIntel' && N.maxTouchPoints > 1);
  const standalone = (() => { try { return matchMedia('(display-mode: standalone)').matches || N.standalone === true; } catch { return false; } })();
  W.QHost = {
    web: true, ios, standalone,
    noSave: {
      short: 'No hay conexión con tu cuenta: los cambios no se guardan',
      long: 'No se pudo conectar con tu cuenta, así que los cambios no se guardarán. Recarga la página o vuelve a entrar.',
    },
  };

  /* ---------- utilidades ---------- */
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const err = (code, message) => Object.assign(new Error(message || code), {code});
  const call = f => { try { return Promise.resolve(f()); } catch (e) { return Promise.reject(e); } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const codeOf = e => String(e?.code || 'error').replace(/^(auth|firestore)\//, '');
  const domReady = new Promise(r => (D.readyState === 'loading' ? D.addEventListener('DOMContentLoaded', r, {once: true}) : r()));
  let signedIn;
  const ready = new Promise(a => { signedIn = a; });
  let FB = null, auth = null, fs = null, cur = null, leaving = false;

  /* ---------- configuración (firebase-config.js) ---------- */
  function readConfig() {
    let c = W.QUINCENAS_FIREBASE;
    // Si se pegó el bloque de Firebase tal cual («const firebaseConfig = {…}»), también sirve.
    if (!c) { try { c = firebaseConfig; } catch {} } // eslint-disable-line no-undef
    if (!c || typeof c !== 'object') return null;
    const need = ['apiKey', 'authDomain', 'projectId', 'appId'];
    if (need.some(k => typeof c[k] !== 'string' || !c[k].trim() || /PEGA_AQUI/i.test(c[k]))) return null;
    return c;
  }

  /* ---------- datos: Firestore ---------- */
  // La app usa rutas «data/users/<id>/<documento>»; en Firestore viven en «users/<id>/data/<documento>».
  const PATH = /^data\/users\/([^/]+)(?:\/([^/]+))?$/;
  function parse(path, isDoc) {
    const m = PATH.exec(String(path));
    if (!m || !cur || m[1] !== cur.uid || Boolean(m[2]) !== isDoc) throw err('permission_denied', 'Ruta no permitida: ' + path);
    return m[2];
  }
  // Códigos de error en el formato de la app (con «_»). Los de la lectura, en palabras: se muestran en pantalla.
  function fsErr(e, reading) {
    const c = codeOf(e);
    if (reading) {
      const t = {
        'permission-denied': 'sin permiso: revisa las reglas de Firestore',
        'not-found': 'falta crear la base de datos de Firestore',
        'unauthenticated': 'tu sesión se cerró: vuelve a entrar',
      }[c];
      if (t) return err(t, e?.message);
    }
    return err(c.replace(/-/g, '_'), e?.message);
  }
  // Firestore guarda cada cambio en este equipo al instante y lo sube en cuanto hay conexión.
  // Se espera un momento la confirmación del servidor; sin internet, el cambio queda en cola y no se pierde.
  function settle(p) {
    return new Promise((resolve, reject) => {
      let over = false;
      const t = setTimeout(() => { over = true; resolve(); }, N.onLine === false ? 300 : 4000);
      p.then(() => { clearTimeout(t); if (!over) { over = true; resolve(); } },
        e => { clearTimeout(t); if (!over) { over = true; reject(fsErr(e)); } else lateError(e); });
    });
  }
  // Lo que no cabe tal cual en Firestore (por ejemplo, listas dentro de listas) se guarda como texto JSON.
  const boxed = d => ({_json: JSON.stringify(d), v: d.v ?? null, kind: d.kind ?? null, ts: d.ts ?? null});
  const unbox = d => { if (d && typeof d._json === 'string') { try { return JSON.parse(d._json); } catch {} } return d; };
  function write(ref, data) {
    const d = JSON.parse(JSON.stringify(data ?? {}));
    const p = call(() => FB.setDoc(ref, d)).catch(e => {
      if (codeOf(e) === 'invalid-argument') return FB.setDoc(ref, boxed(d));
      throw e;
    });
    return settle(p);
  }
  const wrapDoc = d => ({id: d.id, exists: () => true, data: () => unbox(d.data())});
  const wrapSnap = s => ({
    docs: s.docs.map(wrapDoc), size: s.size, empty: s.empty,
    docChanges: () => s.docChanges().map(c => ({type: c.type, doc: wrapDoc(c.doc)})),
    metadata: {fromCache: s.metadata.fromCache, hasPendingWrites: s.metadata.hasPendingWrites},
  });
  const db = {
    doc(path) {
      const id = parse(path, true), ref = FB.doc(fs, 'users', cur.uid, 'data', id);
      return {
        set: data => write(ref, data),
        delete: () => settle(call(() => FB.deleteDoc(ref))),
      };
    },
    collection(path) {
      parse(path, false);
      const ref = FB.collection(fs, 'users', cur.uid, 'data');
      return {
        onSnapshot(next, error) {
          return FB.onSnapshot(ref, {includeMetadataChanges: true},
            s => { try { next(wrapSnap(s)); } catch (e) { console.error(e); } },
            e => { try { error?.(fsErr(e, true)); } catch (x) { console.error(x); } });
        },
      };
    },
  };

  /* ---------- archivos (respaldo, movimientos, calendario) ---------- */
  const MIME = {json: 'application/json', csv: 'text/csv', ics: 'text/calendar', txt: 'text/plain'};
  const downloads = {
    async save({filename, data, mimeType} = {}) {
      const name = String(filename || 'quincenas.txt');
      const ext = (name.split('.').pop() || '').toLowerCase();
      const type = mimeType || (MIME[ext] || 'application/octet-stream') + ';charset=utf-8';
      const blob = data instanceof Blob ? data : new Blob([data ?? ''], {type});
      // En el iPhone, con la app instalada en inicio, la hoja de Compartir es lo que funciona (Guardar en Archivos, Calendario…).
      if (ios && standalone && typeof File === 'function' && N.canShare) {
        const file = new File([blob], name, {type: blob.type});
        if (N.canShare({files: [file]})) {
          try { await N.share({files: [file]}); return; }
          catch (e) { if (e?.name === 'AbortError') throw err('declined'); }
        }
      }
      const url = URL.createObjectURL(blob), a = D.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener'; a.style.display = 'none';
      D.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
  };

  /* ---------- dirección de reenvío de correos (función de Netlify «buzon») ---------- */
  const mail = {
    async call(action = 'crear') {
      if (N.onLine === false) throw err('offline', 'Sin conexión: inténtalo cuando vuelva el internet');
      const token = await cur.getIdToken();
      let r;
      try { r = await fetch('/.netlify/functions/buzon', {method: 'POST', headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify({action})}); }
      catch { throw err('network', 'No se pudo conectar con el servidor de Quincenas'); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw err('server', j.error || (r.status === 404 ? 'El servidor de correos de Quincenas todavía no está publicado' : 'El servidor de Quincenas no respondió'));
      return j;
    },
  };

  /* ---------- instalar como app ---------- */
  let installEvt = null, installed = standalone;
  W.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; W.dispatchEvent(new Event('q-installable')); });
  W.addEventListener('appinstalled', () => { installEvt = null; installed = true; });
  const desktop = {
    install: {
      state: async () => (installed ? 'installed' : installEvt ? 'available' : 'unavailable'),
      async request() {
        const e = installEvt;
        if (!e) throw err('unavailable', 'El navegador no ofrece instalarla ahora');
        installEvt = null;
        await e.prompt();
        const choice = await Promise.resolve(e.userChoice).catch(() => null);
        if (choice?.outcome === 'accepted') { installed = true; return 'installed'; }
        return 'dismissed';
      },
    },
  };

  /* ---------- lo que la app pide ---------- */
  W.claude = Object.freeze({
    async use(name) {
      switch (name) {
        case 'downloads': return downloads;
        case 'desktop': return desktop;
        case 'user': { const u = await ready; return {id: async () => u.uid, name: async () => u.displayName || u.email || ''}; }
        case 'db': await ready; return db;
        case 'mail': await ready; return mail;
        default: throw err('unavailable', `«${name}» no está disponible en la versión web`);
      }
    },
  });

  /* ---------- service worker y avisos ---------- */
  if ('serviceWorker' in N && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname))) {
    W.addEventListener('load', () => { N.serviceWorker.register('sw.js').catch(() => {}); });
  }
  // Los avisos llevan el ícono de Quincenas (la app solo manda el texto) y esperan a que el service worker esté activo.
  try {
    const SR = W.ServiceWorkerRegistration?.prototype, show = SR?.showNotification;
    if (show) {
      const icon = new URL('icons/icon-192.png', D.baseURI).href, badge = new URL('icons/badge-96.png', D.baseURI).href;
      SR.showNotification = function (title, opts) {
        const o = {icon, badge, lang: 'es', ...(opts || {})};
        if (this.active) return show.call(this, title, o);
        return Promise.race([N.serviceWorker.ready, sleep(5000).then(() => null)])
          .then(r => (r?.active ? show.call(r, title, o) : Promise.reject(new TypeError('El service worker todavía no está activo'))));
      };
    }
  } catch {}

  /* ---------- pantallas propias de la versión web ---------- */
  const LOGO = '<svg viewBox="0 0 200 200" aria-hidden="true"><rect width="200" height="200" rx="45" fill="#1f2d5c"/><rect x="40" y="48" width="120" height="114" rx="20" fill="#fff"/><path d="M45.858 156.142L154.142 53.858A20 20 0 0 1 160 68L160 142A20 20 0 0 1 140 162L60 162A20 20 0 0 1 45.858 156.142Z" fill="#e03a3e"/><g fill="#fff" stroke="#1f2d5c" stroke-width="6"><rect x="69" y="36" width="14" height="24" rx="7"/><rect x="117" y="36" width="14" height="24" rx="7"/></g><g font-family="Poppins,sans-serif" font-size="38" font-weight="700" letter-spacing="-1" text-anchor="middle"><text x="74" y="99" fill="#1f2d5c">15</text><text x="126" y="146" fill="#fff">30</text></g></svg>';
  const CSS = `
html.qa-on,html.qa-on body{overflow:hidden}
#qauth{position:fixed;inset:0;z-index:100;overflow-y:auto;-webkit-overflow-scrolling:touch;background:var(--bg,#eef0f5);color:var(--ink,#1b2233);display:flex;flex-direction:column}
#qauth .qa-in{width:100%;max-width:460px;margin:0 auto;padding:clamp(24px,7vh,64px) 16px 0;flex:1 0 auto;display:flex;flex-direction:column}
#qauth .qa-head{display:flex;align-items:center;gap:14px;margin:0 0 18px}
#qauth .qa-head svg{width:58px;height:58px;flex:none;border-radius:13px;box-shadow:0 8px 20px rgba(31,45,92,.22)}
#qauth .qa-head .title{font-size:30px;letter-spacing:-.02em}
#qauth .qa-sub{color:var(--ink3,#687082);font-size:14px;margin-top:2px}
#qauth .qa-lead{color:var(--ink2,#465062);margin:0 0 16px}
#qauth .qa-wide{width:100%}
#qauth .qa-or{display:flex;align-items:center;gap:10px;margin:18px 0 14px;color:var(--ink3,#687082);font-size:13px}
#qauth .qa-or::before,#qauth .qa-or::after{content:"";flex:1;border-top:1px solid var(--line,#d5d9e2)}
#qauth .qa-pw{display:grid;gap:6px;margin:0 0 14px;font-size:13px;color:var(--ink2,#465062);font-weight:500}
#qauth .qa-pwl{display:flex;align-items:center;justify-content:space-between;gap:10px}
#qauth .qa-pwl .lnk{font-size:13px;min-height:24px}
#qauth .qa-msg{border-radius:6px;padding:10px 12px;margin:0 0 14px;font-size:14px}
#qauth .qa-msg.bad{background:var(--redl,#fdeced);color:#a3262b}
#qauth .qa-msg.ok{background:var(--greenl,#e2f3e9);color:#11693a}
#qauth .qa-links{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px;margin-top:10px}
#qauth .qa-links .lnk{min-height:40px;text-align:left}
#qauth .qa-note{font-size:13px;color:var(--ink3,#687082);text-align:center;margin:16px 0 28px}
#qauth .qa-steps{color:var(--ink2,#465062);padding-left:20px;display:grid;gap:6px;margin:12px 0 0}
#qauth code{font:13px/1.4 ui-monospace,Menlo,Consolas,monospace;background:#f2f3f7;border-radius:4px;padding:1px 5px}
#qauth .sig{margin-top:auto;padding-left:0;padding-right:0}
#qauth [disabled]{opacity:.6;cursor:default}
.qbar{position:fixed;left:50%;top:76px;transform:translateX(-50%);z-index:40;display:flex;align-items:center;gap:10px;width:max-content;max-width:calc(100vw - 24px);border-radius:6px;padding:8px 14px;font-size:13px;line-height:1.35;box-shadow:2px 2px 0 var(--sh,#c3c8d4)}
.qbar i{width:9px;height:9px;border-radius:50%;flex:none}
#qoff{background:#fff7ea;color:#7a4a0c;border:1px solid #f1d3a6}
#qoff i{background:var(--orange,#d97a14)}
#qerr{background:var(--redl,#fdeced);color:#a3262b;border:1px solid #f0b8ba}
#qerr i{background:var(--red,#e03a3e)}
#qerr button{border:0;background:#fff;color:#a3262b;border-radius:4px;min-height:32px;padding:0 10px;font-weight:600}`;

  function injectCss() {
    if (D.getElementById('qweb-css')) return;
    const s = D.createElement('style'); s.id = 'qweb-css'; s.textContent = CSS; D.head.appendChild(s);
  }
  const sigHtml = () => { const img = D.querySelector('footer.sig img'); return img ? `<footer class="sig"><div>${img.outerHTML}</div></footer>` : ''; };
  let box = null;
  function overlay(inner) {
    injectCss();
    if (!box) {
      box = D.createElement('div'); box.id = 'qauth';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'qa-t');
      D.body.appendChild(box);
    }
    box.innerHTML = `<div class="qa-in"><div class="qa-head">${LOGO}<div><p class="title" id="qa-t">Quincenas</p><p class="qa-sub">Tus finanzas, quincena a quincena</p></div></div>${inner}${sigHtml()}</div>`;
    for (const el of D.body.children) if (el !== box && el.tagName !== 'SCRIPT') el.inert = true;
    D.documentElement.classList.add('qa-on');
    return box;
  }
  function hideOverlay() {
    if (!box) return;
    box.remove(); box = null;
    for (const el of D.body.children) el.inert = false;
    D.documentElement.classList.remove('qa-on');
  }

  // Falta la configuración de Firebase (o no cargó la librería).
  function showSetup(why) {
    const sdk = why === 'sdk';
    overlay(`<div class="card pad"><p class="title" style="font-size:20px">${sdk ? 'No cargó la conexión con Firebase' : 'Falta conectar Firebase'}</p>
      ${sdk
        ? '<p class="qa-lead" style="margin-top:8px">No se pudo cargar <code>vendor/firebase.js</code>. Revisa tu internet y recarga la página. Si sigue igual, revisa que en GitHub esté la carpeta <code>vendor</code> con su archivo <code>firebase.js</code>.</p>'
        : `<p class="qa-lead" style="margin-top:8px">Esta copia de Quincenas todavía no tiene la configuración de su proyecto de Firebase.</p>
      <ol class="qa-steps"><li>En GitHub, abre <code>firebase-config.js</code> y toca el lápiz para editarlo.</li><li>Reemplaza cada <code>PEGA_AQUI</code> por el valor de tu proyecto (Firebase › Configuración del proyecto › General › Tus apps), dejando las comillas, y guarda con <b>Commit changes</b>.</li><li>Espera uno o dos minutos a que Netlify publique y recarga esta página.</li></ol>`}
      <div class="acts"><button type="button" class="btn pri" data-qa="reload">Recargar</button></div></div>
      <p class="qa-note">Guía de publicación, paso 2.3.</p>`);
    box.querySelector('[data-qa=reload]').addEventListener('click', () => location.reload());
  }

  function authMsg(e) {
    const c = codeOf(e);
    if (c.startsWith('api-key-not-valid') || c === 'invalid-api-key') return 'La configuración de Firebase no es válida: revisa los valores de firebase-config.js.';
    switch (c) {
      case 'unauthorized-domain': return `Este sitio todavía no está autorizado en Firebase. En Firebase › Authentication › Configuración › Dominios autorizados, agrega ${location.hostname}.`;
      case 'operation-not-allowed': case 'configuration-not-found': return 'Este método de entrada no está activado. En Firebase › Authentication › Método de acceso, activa Google y Correo electrónico/contraseña.';
      case 'admin-restricted-operation': return 'Crear cuentas nuevas está desactivado en Firebase (Authentication › Configuración › Acciones del usuario).';
      case 'popup-blocked': return 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes para este sitio o entra con tu correo.';
      case 'popup-closed-by-user': case 'cancelled-popup-request': case 'user-cancelled': return '';
      case 'operation-not-supported-in-this-environment': case 'web-storage-unsupported': return 'Aquí no se puede entrar con Google. Entra con tu correo y contraseña.';
      case 'network-request-failed': return 'No hay conexión con Firebase. Revisa tu internet e intenta de nuevo.';
      case 'invalid-email': return 'Ese correo no es válido.';
      case 'missing-email': return 'Escribe tu correo.';
      case 'missing-password': return 'Escribe tu contraseña.';
      case 'invalid-credential': case 'invalid-login-credentials': case 'wrong-password': case 'user-not-found':
        return 'Correo o contraseña incorrectos. Si aún no tienes cuenta, toca «Crear una»; si la creaste con Google, usa «Continuar con Google».';
      case 'email-already-in-use': return 'Ya hay una cuenta con ese correo. Toca «Entrar» (o «Continuar con Google» si la creaste así).';
      case 'weak-password': case 'password-does-not-meet-requirements': return 'La contraseña debe tener al menos 6 caracteres.';
      case 'too-many-requests': return 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.';
      case 'user-disabled': return 'Esta cuenta está desactivada.';
      case 'account-exists-with-different-credential': return 'Ese correo ya tiene cuenta con otro método. Entra con tu correo y contraseña.';
      case 'internal-error': return 'Firebase no respondió bien. Intenta de nuevo en un momento.';
      default: return `No se pudo entrar (${c}).`;
    }
  }

  // Pantalla para entrar o crear la cuenta.
  function showAuth(note) {
    let mode = 'in', busy = false;
    const el = overlay(`<div class="card pad">
      <p class="qa-lead">Lleva lo que cobras y lo que pagas cada quincena, desde qué cuenta sale cada pago y cuánto te queda en cada una.</p>
      <button type="button" class="btn qa-wide" data-qa="google">Continuar con Google</button>
      <p class="qa-or">o con tu correo</p>
      <form data-qa="form" novalidate>
        <label class="f" data-qa="namef" hidden>Tu nombre (opcional)<input name="fullname" autocomplete="name" maxlength="60"></label>
        <label class="f">Correo<input name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" required></label>
        <div class="qa-pw"><span class="qa-pwl"><label for="qa-pass">Contraseña</label><button type="button" class="lnk" data-qa="eye">Mostrar</button></span><input id="qa-pass" name="pass" type="password" autocomplete="current-password" required></div>
        <p class="qa-msg" role="alert" hidden></p>
        <button type="submit" class="btn pri qa-wide" data-qa="main">Entrar</button>
      </form>
      <div class="qa-links"><button type="button" class="lnk" data-qa="mode">¿No tienes cuenta? Crear una</button><button type="button" class="lnk" data-qa="reset">¿Olvidaste tu contraseña?</button></div>
    </div>
    <p class="qa-note">Cada persona entra con su propia cuenta y solo ve sus datos.</p>`);
    const $ = s => el.querySelector(s), form = $('[data-qa=form]'), F = form.elements, msgEl = $('.qa-msg'), mainBtn = $('[data-qa=main]');
    const msg = (text, kind = 'bad') => { msgEl.textContent = text || ''; msgEl.className = 'qa-msg ' + kind; msgEl.hidden = !text; };
    const setBusy = (on, label) => {
      busy = on;
      el.querySelectorAll('button,input').forEach(b => { b.disabled = on; });
      mainBtn.textContent = on ? (label || 'Un momento…') : mode === 'in' ? 'Entrar' : 'Crear cuenta';
    };
    const setMode = m => {
      mode = m;
      $('[data-qa=namef]').hidden = m === 'in';
      $('[data-qa=reset]').hidden = m !== 'in';
      F.pass.autocomplete = m === 'in' ? 'current-password' : 'new-password';
      F.pass.placeholder = m === 'in' ? '' : 'Mínimo 6 caracteres';
      $('[data-qa=mode]').textContent = m === 'in' ? '¿No tienes cuenta? Crear una' : '¿Ya tienes cuenta? Entrar';
      mainBtn.textContent = m === 'in' ? 'Entrar' : 'Crear cuenta';
      msg('');
    };
    if (note) msg(note);
    $('[data-qa=eye]').addEventListener('click', e => {
      const show = F.pass.type === 'password';
      F.pass.type = show ? 'text' : 'password'; e.target.textContent = show ? 'Ocultar' : 'Mostrar';
    });
    $('[data-qa=mode]').addEventListener('click', () => setMode(mode === 'in' ? 'new' : 'in'));
    $('[data-qa=google]').addEventListener('click', async () => {
      if (busy) return;
      msg(''); setBusy(true, 'Abriendo Google…');
      try {
        const p = new FB.GoogleAuthProvider();
        p.setCustomParameters?.({prompt: 'select_account'});
        await FB.signInWithPopup(auth, p);
      } catch (e) { setBusy(false); msg(authMsg(e)); }
    });
    $('[data-qa=reset]').addEventListener('click', async () => {
      if (busy) return;
      const email = F.email.value.trim();
      if (!email) { msg('Escribe tu correo arriba y vuelve a tocar «¿Olvidaste tu contraseña?».'); F.email.focus(); return; }
      setBusy(true, 'Enviando…');
      try {
        await FB.sendPasswordResetEmail(auth, email);
        setBusy(false);
        msg(`Si hay una cuenta con ${email}, te llegará un correo para crear una contraseña nueva. Revisa también el correo no deseado.`, 'ok');
      } catch (e) { setBusy(false); msg(authMsg(e)); }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const email = F.email.value.trim(), pass = F.pass.value, name = F.fullname.value.trim();
      if (!email) { msg('Escribe tu correo.'); F.email.focus(); return; }
      if (!pass) { msg('Escribe tu contraseña.'); F.pass.focus(); return; }
      if (mode === 'new' && pass.length < 6) { msg('La contraseña debe tener al menos 6 caracteres.'); F.pass.focus(); return; }
      msg(''); setBusy(true, mode === 'in' ? 'Entrando…' : 'Creando tu cuenta…');
      try {
        if (mode === 'in') await FB.signInWithEmailAndPassword(auth, email, pass);
        else {
          const cred = await FB.createUserWithEmailAndPassword(auth, email, pass);
          if (name) {
            await FB.updateProfile(cred.user, {displayName: name}).catch(() => {});
            if (W.QAccount) W.QAccount.name = name;
          }
        }
      } catch (x) { setBusy(false); msg(authMsg(x)); }
    });
  }

  /* ---------- cerrar sesión ---------- */
  async function signOutFlow() {
    await sleep(700); // la app manda sus últimos cambios
    let pending = false;
    try { await Promise.race([FB.waitForPendingWrites(fs), sleep(6000).then(() => { pending = true; })]); } catch {}
    if (pending && !W.confirm('Hay cambios que todavía no se subieron a tu cuenta (parece que no hay internet). Si cierras sesión ahora, se perderán.\n\n¿Cerrar sesión de todos modos?')) return;
    leaving = true;
    try { await FB.signOut(auth); } catch {}
    // En este equipo no queda copia de tus datos.
    try { await FB.terminate(fs); await FB.clearIndexedDbPersistence(fs); } catch {}
    location.replace(location.pathname + location.search); // de vuelta a la pantalla para entrar (y luego a Inicio)
  }

  /* ---------- avisos propios: sin internet y cambios que no se pudieron subir ---------- */
  function bar(id, html) {
    injectCss();
    let el = D.getElementById(id);
    if (!html) { el?.remove(); return null; }
    if (!el) { el = D.createElement('div'); el.id = id; el.className = 'qbar'; el.setAttribute('role', 'status'); D.body.appendChild(el); }
    el.innerHTML = html;
    return el;
  }
  const offlineBar = () => bar('qoff', N.onLine === false ? '<i></i><span>Sin internet: tus cambios quedan en este equipo y se suben cuando vuelva la conexión.</span>' : '');
  W.addEventListener('online', offlineBar);
  W.addEventListener('offline', offlineBar);
  function lateError(e) {
    const el = bar('qerr', `<i></i><span>No se pudo subir un cambio a tu cuenta (${esc(codeOf(e))}). Recarga la página para ver lo que quedó guardado.</span><button type="button">Recargar</button>`);
    el?.querySelector('button')?.addEventListener('click', () => location.reload());
  }

  /* ---------- arranque ---------- */
  domReady.then(() => {
    injectCss();
    offlineBar();
    FB = W.QFirebase;
    if (!FB) return showSetup('sdk');
    const cfg = readConfig();
    if (!cfg) return showSetup('config');
    try {
      const app = FB.initializeApp(cfg);
      auth = FB.getAuth(app);
      auth.languageCode = 'es';
      try { fs = FB.initializeFirestore(app, {localCache: FB.persistentLocalCache({tabManager: FB.persistentMultipleTabManager()})}); }
      catch { fs = FB.getFirestore(app); }
    } catch (e) {
      console.error(e);
      return showSetup('config');
    }
    FB.onAuthStateChanged(auth, u => {
      if (u) {
        if (cur && cur.uid !== u.uid) { location.reload(); return; }
        cur = u;
        W.QAccount = {email: u.email || '', name: u.displayName || '', signOut: signOutFlow};
        hideOverlay();
        signedIn(u);
      } else if (cur) {
        // La sesión terminó (en otra pestaña o desde Firebase): se vuelve a la pantalla para entrar.
        if (!leaving) location.reload();
      } else showAuth();
    }, e => showAuth(authMsg(e)));
  });
})();
