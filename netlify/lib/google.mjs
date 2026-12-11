/* Quincenas · servidor (funciones de Netlify).
   Acceso a Firebase con la cuenta de servicio guardada en la variable FIREBASE_SERVICE_ACCOUNT (el JSON completo que da Firebase).
   Sin librerías: firma con node:crypto y llama a las API REST de Google. */
import crypto from 'node:crypto';

let SA = null, TOKEN = null, CERTS = null;
const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();
export const http = {fetch: (...a) => fetch(...a)}; // se reemplaza en las pruebas

export function account() {
  if (SA) return SA;
  const raw = env('FIREBASE_SERVICE_ACCOUNT');
  if (!raw) throw new Error('Falta la variable FIREBASE_SERVICE_ACCOUNT en Netlify');
  let j; try { j = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT no es un JSON válido'); }
  if (!j.client_email || !j.private_key || !j.project_id) throw new Error('FIREBASE_SERVICE_ACCOUNT no tiene client_email, private_key y project_id');
  SA = {email: j.client_email, key: j.private_key.replace(/\\n/g, '\n'), project: j.project_id};
  return SA;
}
export const mailDomain = () => env('MAIL_DOMAIN').toLowerCase().replace(/^@/, '');

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (TOKEN && TOKEN.exp > now + 60) return TOKEN.value;
  const sa = account();
  const head = b64u(JSON.stringify({alg: 'RS256', typ: 'JWT'}));
  const body = b64u(JSON.stringify({iss: sa.email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600}));
  const sig = b64u(crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), sa.key));
  const r = await http.fetch('https://oauth2.googleapis.com/token', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${sig}`})});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google no aceptó la cuenta de servicio: ' + (j.error_description || j.error || r.status));
  TOKEN = {value: j.access_token, exp: now + (Number(j.expires_in) || 3600)};
  return TOKEN.value;
}

/* ---------- Firestore (REST) ---------- */
const enc = v => {
  if (v === null || v === undefined) return {nullValue: null};
  if (typeof v === 'boolean') return {booleanValue: v};
  if (typeof v === 'number') return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if (typeof v === 'string') return {stringValue: v};
  if (Array.isArray(v)) return {arrayValue: {values: v.map(enc)}};
  return {mapValue: {fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]))}};
};
const dec = v => {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
};
const docUrl = path => `https://firestore.googleapis.com/v1/projects/${account().project}/databases/(default)/documents/${path.split('/').map(encodeURIComponent).join('/')}`;
async function fsCall(path, opt = {}, query = '') {
  const r = await http.fetch(docUrl(path) + query, {...opt, headers: {authorization: 'Bearer ' + await accessToken(), 'content-type': 'application/json', ...(opt.headers || {})}});
  return r;
}
export async function getDoc(path) {
  const r = await fsCall(path);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Firestore (leer ${path}): ${r.status}`);
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields || {}).map(([k, x]) => [k, dec(x)]));
}
// onlyNew: no pisa un documento que ya existe (devuelve false si ya estaba).
export async function setDoc(path, data, {onlyNew = false} = {}) {
  const r = await fsCall(path, {method: 'PATCH', body: JSON.stringify({fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)]))})}, onlyNew ? '?currentDocument.exists=false' : '');
  if (onlyNew && (r.status === 409 || r.status === 400 || r.status === 412)) { const t = await r.text(); if (/ALREADY_EXISTS|FAILED_PRECONDITION|exists/i.test(t)) return false; throw new Error(`Firestore (crear ${path}): ${r.status} ${t.slice(0, 200)}`); }
  if (!r.ok) throw new Error(`Firestore (guardar ${path}): ${r.status} ${(await r.text()).slice(0, 200)}`);
  return true;
}
export async function deleteDoc(path) {
  const r = await fsCall(path, {method: 'DELETE'});
  if (!r.ok && r.status !== 404) throw new Error(`Firestore (borrar ${path}): ${r.status}`);
}

/* ---------- sesión de la app: verificar el token de Firebase Authentication ---------- */
export async function verifyIdToken(tok) {
  const parts = String(tok || '').split('.');
  if (parts.length !== 3) throw new Error('sesión inválida');
  const head = JSON.parse(unb64u(parts[0]).toString()), p = JSON.parse(unb64u(parts[1]).toString());
  if (head.alg !== 'RS256' || !head.kid) throw new Error('sesión inválida');
  const now = Math.floor(Date.now() / 1000);
  if (!CERTS || CERTS.exp < now) {
    const r = await http.fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    if (!r.ok) throw new Error('no se pudieron leer los certificados de Google');
    const age = Number((/max-age=(\d+)/.exec(r.headers.get('cache-control') || '') || [])[1]) || 3600;
    CERTS = {keys: await r.json(), exp: now + age};
  }
  const cert = CERTS.keys[head.kid];
  if (!cert) throw new Error('sesión inválida');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), new crypto.X509Certificate(cert).publicKey, unb64u(parts[2]));
  const proj = account().project;
  if (!ok || p.aud !== proj || p.iss !== 'https://securetoken.google.com/' + proj || !(p.exp > now) || !(p.iat <= now + 300) || !p.sub || typeof p.sub !== 'string' || p.sub.length > 128) throw new Error('sesión inválida');
  return p.sub;
}
export const json = (status, data) => new Response(JSON.stringify(data), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}});
