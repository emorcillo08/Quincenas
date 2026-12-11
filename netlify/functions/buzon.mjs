/* Quincenas · la dirección de reenvío de cada usuario.
   La app llama con su sesión de Firebase (Authorization: Bearer <token>) y {action: 'crear' | 'cambiar' | 'quitar'}.
   Guarda buzones/<código> = {uid} (solo el servidor lo lee) y users/<uid>/data/buzon = {token, address} (la app lo ve). */
import crypto from 'node:crypto';
import {getDoc, setDoc, deleteDoc, verifyIdToken, mailDomain, json} from '../lib/google.mjs';

const ABC = 'abcdefghjkmnpqrstuvwxyz23456789'; // sin letras que se confunden (i, l, o, 0, 1)
const newToken = () => Array.from(crypto.randomBytes(10), x => ABC[x % ABC.length]).join('');

export default async req => {
  if (req.method !== 'POST') return json(405, {error: 'solo POST'});
  const domain = mailDomain();
  if (!domain) return json(500, {error: 'Falta la variable MAIL_DOMAIN en Netlify'});
  let uid;
  try { uid = await verifyIdToken((/^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '') || [])[1]); }
  catch { return json(401, {error: 'Vuelve a entrar a Quincenas e inténtalo otra vez.'}); }
  let action = 'crear';
  try { action = String((await req.json()).action || 'crear'); } catch {}
  try {
    const mine = await getDoc(`users/${uid}/data/buzon`);
    if (action === 'crear' && mine?.token) return json(200, {address: mine.address, token: mine.token});
    if (mine?.token && (action === 'cambiar' || action === 'quitar')) await deleteDoc('buzones/' + mine.token);
    if (action === 'quitar') { await deleteDoc(`users/${uid}/data/buzon`); return json(200, {address: ''}); }
    if (action !== 'crear' && action !== 'cambiar') return json(400, {error: 'acción desconocida'});
    let token;
    for (let i = 0; i < 5 && !token; i++) { const t = newToken(); if (await setDoc('buzones/' + t, {uid, at: Date.now()}, {onlyNew: true})) token = t; }
    if (!token) return json(500, {error: 'No se pudo crear la dirección. Inténtalo otra vez.'});
    const address = `${token}@${domain}`, now = Date.now();
    await setDoc(`users/${uid}/data/buzon`, {token, address, at: now, v: 3, kind: 'buzon', ts: now});
    return json(200, {address, token});
  } catch (e) {
    console.error(e);
    return json(500, {error: 'El servidor no pudo guardar la dirección (revisa la configuración de Netlify).'});
  }
};
