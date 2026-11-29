// Quincenas · conexión con Firebase (cuenta de cada persona + base de datos).
// La app (index.html) pide sus servicios con window.claude.use(nombre): 'db', 'user', 'downloads' y 'desktop'.
// Este archivo los responde con Firebase y muestra la pantalla para entrar.
import { firebaseConfig } from './firebase-config.js';
import {
  initializeApp, getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  doc, setDoc, deleteDoc, collection, onSnapshot, terminate, clearIndexedDbPersistence,
} from './vendor/firebase.js';

const W = window, D = document;

/* ---------- pantalla para entrar ---------- */
const LOGO = '<svg viewBox="0 0 200 200" aria-hidden="true"><rect width="200" height="200" rx="45" fill="#1f2d5c"/><rect x="40" y="48" width="120" height="114" rx="20" fill="#fff"/><path d="M45.858 156.142L154.142 53.858A20 20 0 0 1 160 68L160 142A20 20 0 0 1 140 162L60 162A20 20 0 0 1 45.858 156.142Z" fill="#e03a3e"/><g fill="#fff" stroke="#1f2d5c" stroke-width="6"><rect x="69" y="36" width="14" height="24" rx="7"/><rect x="117" y="36" width="14" height="24" rx="7"/></g><g font-family="Poppins,sans-serif" font-size="38" font-weight="700" letter-spacing="-1" text-anchor="middle"><text x="74" y="99" fill="#1f2d5c">15</text><text x="126" y="146" fill="#fff">30</text></g></svg>';
const CSS = `
#qauth{position:fixed;inset:0;z-index:1000;overflow:auto;background:var(--bg,#eef0f5);display:flex;flex-direction:column;align-items:center;padding:28px 16px 0;font-family:var(--f,Poppins,system-ui,sans-serif);color:var(--ink,#1b2233)}
.qa-box{width:100%;max-width:420px;background:#fff;border:1px solid var(--line,#d5d9e2);border-radius:14px;box-shadow:4px 4px 0 var(--sh,#c3c8d4);padding:26px 22px;margin:auto 0 20px}
.qa-head{display:flex;align-items:center;gap:14px;margin-bottom:8px}
.qa-head svg{width:56px;height:56px;border-radius:12px;flex:none;box-shadow:0 8px 20px rgba(31,45,92,.22)}
.qa-head h1{margin:0;font-size:30px;font-weight:700;letter-spacing:-.02em;color:var(--navy,#1f2d5c)}
.qa-lead{margin:0 0 18px;color:var(--ink2,#465062);font-size:15px;line-height:1.45}
.qa-btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;border-radius:8px;font:inherit;font-weight:700;font-size:15px;cursor:pointer}
.qa-google{background:#fff;color:var(--navy,#1f2d5c);border:1.5px solid var(--navy,#1f2d5c)}
.qa-pri{background:var(--navy,#1f2d5c);color:#fff;border:0;box-shadow:3px 3px 0 var(--navy2,#141f48);margin-top:4px}
.qa-btn[disabled]{opacity:.6;cursor:wait}
.qa-or{display:flex;align-items:center;gap:10px;margin:18px 0 12px;color:var(--ink3,#687082);font-size:13px}
.qa-or::before,.qa-or::after{content:"";flex:1;height:1px;background:var(--line2,#e8eaf0)}
.qa-form{display:grid;gap:12px}
.qa-form label{display:grid;gap:6px;font-size:14px;font-weight:600;color:var(--ink2,#465062)}
.qa-form input{font:inherit;font-size:16px;min-height:46px;padding:0 12px;border:1px solid var(--line,#d5d9e2);border-radius:8px;background:#f8f9fc;color:var(--ink,#1b2233)}
.qa-form input:focus{outline:2px solid var(--blue,#2459c8);outline-offset:1px;background:#fff}
.qa-msg{margin:0;font-size:14px;font-weight:500;line-height:1.4;color:#1d5f3a;background:#e2f3e9;border-radius:8px;padding:10px 12px}
.qa-msg.err{color:#a3262b;background:var(--redl,#fdeced)}
.qa-links{display:grid;gap:2px;margin:12px 0 0;justify-items:center}
.qa-lnk{border:0;background:none;color:var(--blue,#2459c8);font:inherit;font-size:14px;font-weight:600;min-height:40px;padding:0 8px;cursor:pointer}
.qa-note{margin:10px 0 0;text-align:center;font-size:13px;color:var(--ink3,#687082)}
.qa-sig{padding:4px 0 28px}
.qa-sig img{display:block;width:200px;height:auto}`;
const MODES = {
  login: {pass: true, passLbl: 'Contraseña', ac: 'current-password', submit: 'Entrar', links: ['signup', 'reset']},
  signup: {pass: true, passLbl: 'Crea una contraseña (mínimo 6 caracteres)', ac: 'new-password', submit: 'Crear cuenta', links: ['login']},
  reset: {pass: false, submit: 'Enviarme el enlace', links: ['login']},
};
let box = null, mode = 'login';
function buildAuth() {
  if (box) return box;
  const st = D.createElement('style'); st.textContent = CSS; D.head.appendChild(st);
  const sig = D.querySelector('footer.sig img');
  box = D.createElement('div');
  box.id = 'qauth'; box.hidden = true;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'qa-t');
  box.innerHTML = `<div class="qa-box">
    <div class="qa-head">${LOGO}<h1 id="qa-t">Quincenas</h1></div>
    <p class="qa-lead">Lleva lo que cobras y lo que pagas cada quincena, desde qué banco sale cada pago y cuánto te queda en cada uno.</p>
    <button type="button" class="qa-btn qa-google" data-q="google">Continuar con Google</button>
    <p class="qa-or"><span>o con tu correo</span></p>
    <form class="qa-form" novalidate>
      <label>Correo<input type="email" name="email" autocomplete="email" inputmode="email" required></label>
      <label data-pass><span data-passlbl>Contraseña</span><input type="password" name="pass" autocomplete="current-password" required></label>
      <p class="qa-msg" role="alert" hidden></p>
      <button type="submit" class="qa-btn qa-pri" data-submit>Entrar</button>
    </form>
    <p class="qa-links"><button type="button" class="qa-lnk" data-q="signup">¿No tienes cuenta? Créala aquí</button><button type="button" class="qa-lnk" data-q="reset">¿Olvidaste tu contraseña?</button><button type="button" class="qa-lnk" data-q="login">Ya tengo cuenta: entrar</button></p>
    <p class="qa-note">Tus datos son privados: solo tú los ves al entrar con tu cuenta.</p>
  </div>${sig ? `<footer class="qa-sig">${sig.outerHTML}</footer>` : ''}`;
  D.body.appendChild(box);
  setMode('login');
  return box;
}
const $q = s => box.querySelector(s);
function setMode(m, keepMsg) {
  mode = m; const c = MODES[m];
  $q('[data-pass]').hidden = !c.pass;
  if (c.pass) { $q('[data-passlbl]').textContent = c.passLbl; $q('[name=pass]').autocomplete = c.ac; }
  $q('[data-submit]').textContent = c.submit;
  box.querySelectorAll('.qa-lnk').forEach(b => { b.hidden = !c.links.includes(b.dataset.q); });
  if (!keepMsg) msg('');
}
function msg(t, err) { const p = $q('.qa-msg'); p.textContent = t; p.hidden = !t; p.classList.toggle('err', !!err); }
function busy(on) { box.querySelectorAll('.qa-btn').forEach(b => { b.disabled = on; }); }
function showAuth() { buildAuth().hidden = false; D.documentElement.style.overflow = 'hidden'; }
function hideAuth() { if (box) box.hidden = true; D.documentElement.style.overflow = ''; }
function errText(e) {
  const c = String(e?.code || '').replace(/^auth\//, '');
  return ({
    'invalid-email': 'Ese correo no es válido.',
    'missing-email': 'Escribe tu correo.',
    'missing-password': 'Escribe tu contraseña.',
    'weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'email-already-in-use': 'Ya existe una cuenta con ese correo. Entra con tu contraseña o con Google.',
    'invalid-credential': 'Correo o contraseña incorrectos.',
    'invalid-login-credentials': 'Correo o contraseña incorrectos.',
    'wrong-password': 'Correo o contraseña incorrectos.',
    'user-not-found': 'Correo o contraseña incorrectos.',
    'user-disabled': 'Esta cuenta está desactivada.',
    'too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
    'network-request-failed': 'Sin conexión. Revisa tu internet y vuelve a intentarlo.',
    'popup-closed-by-user': '', 'cancelled-popup-request': '', 'user-cancelled': '',
    'popup-blocked': 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes o entra con tu correo.',
    'operation-not-supported-in-this-environment': 'Aquí no se puede entrar con Google. Entra con tu correo.',
    'web-storage-unsupported': 'Aquí no se puede entrar con Google. Entra con tu correo.',
    'unauthorized-domain': 'Este sitio todavía no está autorizado en Firebase (Authentication › Configuración › Dominios autorizados).',
    'operation-not-allowed': 'Este método de entrada no está activado en Firebase (Authentication › Método de acceso).',
  })[c] ?? `No se pudo entrar (${c || 'error'}). Intenta de nuevo.`;
}

/* ---------- arranque ---------- */
const configured = !!firebaseConfig?.apiKey && !/PEGA/i.test(`${firebaseConfig.apiKey}${firebaseConfig.projectId}`);
try {
  if (!configured) {
    showAuth();
    msg('Falta conectar Firebase: abre el archivo firebase-config.js y pega la configuración de tu proyecto.', true);
    box.querySelectorAll('button, input').forEach(x => { x.disabled = true; });
    W.__fbFail(new Error('firebase-config'));
  } else start();
} catch (e) {
  console.error(e);
  W.__fbFail(e);
}

function start() {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  let fs;
  try { fs = initializeFirestore(app, {ignoreUndefinedProperties: true, localCache: persistentLocalCache({tabManager: persistentMultipleTabManager()})}); }
  catch { fs = initializeFirestore(app, {ignoreUndefinedProperties: true, localCache: memoryLocalCache()}); }

  // Mismos caminos que usa la app: data/users/<id>/<documento> se guarda como users/<id>/data/<documento>.
  const path = p => String(p).replace(/^data\/users\/([^/]+)/, 'users/$1/data');
  const db = {
    doc: p => { const ref = doc(fs, path(p)); return {set: data => setDoc(ref, data), delete: () => deleteDoc(ref)}; },
    collection: p => ({onSnapshot: (next, error) => onSnapshot(collection(fs, path(p)), {includeMetadataChanges: true}, next, error)}),
  };
  const downloads = {
    save: async ({filename, data, mimeType}) => {
      const type = mimeType || (/\.csv$/i.test(filename) ? 'text/csv;charset=utf-8' : 'application/json');
      const url = URL.createObjectURL(new Blob([data], {type}));
      const a = Object.assign(D.createElement('a'), {href: url, download: filename});
      D.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return {status: 'saved'};
    },
  };
  // Instalar como app: el navegador avisa con 'beforeinstallprompt' (lo guarda el arranque de index.html en window.__bip).
  const desktop = {
    install: {
      state: async () => (W.__bip ? 'available' : 'unavailable'),
      request: async () => { const e = W.__bip; if (!e) return 'unavailable'; e.prompt(); const r = await e.userChoice; W.__bip = null; return r.outcome === 'accepted' ? 'installed' : 'dismissed'; },
    },
  };

  let gotUser; const userReady = new Promise(r => { gotUser = r; });
  let first = true;
  onAuthStateChanged(auth, u => {
    if (u) {
      W.QAccount = {
        email: u.email, name: u.displayName,
        signOut: async () => {
          try { await signOut(auth); } catch {}
          try { await terminate(fs); await clearIndexedDbPersistence(fs); } catch {} // no dejar datos guardados en este equipo
          location.reload();
        },
      };
      hideAuth(); gotUser(u);
    } else if (!first) location.reload(); // cerró sesión en otra pestaña
    else showAuth();
    first = false;
  });

  buildAuth();
  const form = $q('form');
  box.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-q]'); if (!b) return;
    if (b.dataset.q !== 'google') return setMode(b.dataset.q);
    busy(true); msg('');
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (e) { const t = errText(e); if (t) msg(t, true); }
    finally { busy(false); }
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const email = form.email.value.trim(), pass = form.pass.value;
    if (!email) return msg('Escribe tu correo.', true);
    if (mode !== 'reset' && !pass) return msg('Escribe tu contraseña.', true);
    busy(true); msg('');
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email);
        setMode('login', true);
        msg(`Si ${email} tiene una cuenta, te llegará un correo para crear una nueva contraseña. Revisa también la carpeta de no deseados.`);
      } else if (mode === 'signup') await createUserWithEmailAndPassword(auth, email, pass);
      else await signInWithEmailAndPassword(auth, email, pass);
    } catch (e) { msg(errText(e), true); }
    finally { busy(false); }
  });

  W.__fbReady({
    use: async name => {
      if (name === 'db') return db;
      if (name === 'user') { const u = await userReady; return {id: async () => u.uid}; }
      if (name === 'downloads') return downloads;
      if (name === 'desktop') return desktop;
      return null;
    },
  });
}
