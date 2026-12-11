/* Quincenas · recibe los correos reenviados (Forward Email los manda aquí, uno por petición).
   Cada usuario tiene una dirección <código>@MAIL_DOMAIN; el código se busca en buzones/<código> → uid.
   Lo que se lee queda como pendiente en users/<uid>/data/in-<id>: la app lo muestra y la persona lo confirma.
   No se guarda el correo: solo lo que se leyó (o, si no se reconoce, el asunto y el remitente). */
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import {getDoc, setDoc, mailDomain, json} from '../lib/google.mjs';
import {parseMail} from '../lib/formatos.mjs';

export const net = {reverse: ip => dns.reverse(ip), lookup: h => dns.lookup(h, {all: true})}; // se reemplaza en las pruebas

// Solo se aceptan envíos de los servidores de Forward Email (el nombre inverso de la IP termina en forwardemail.net y apunta de vuelta a esa IP).
async function fromForwardEmail(ip) {
  if (!ip) return false;
  try {
    for (const h of await net.reverse(ip)) {
      if (!/(^|\.)forwardemail\.net\.?$/i.test(h)) continue;
      if ((await net.lookup(h)).some(a => a.address === ip)) return true;
    }
  } catch {}
  return false;
}
const addrs = v => (Array.isArray(v) ? v : [v]).flatMap(x => typeof x === 'string' ? [x] : x?.address ? [x.address] : x?.value ? addrs(x.value) : []);
const fromOf = b => addrs(b.from?.value || b.from).join(', ') || String(b.session?.sender || '');
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function readMail(b) {
  const subj = clip(b.subject, 140), from = clip(fromOf(b), 140), text = b.text || b.html || '';
  // Gmail pide confirmar la dirección de reenvío: se muestra el código en la app.
  if (/forwarding-noreply@google\.com/i.test(from) || /confirmaci[oó]n de reenv[ií]o|forwarding confirmation/i.test(subj)) {
    const code = (/\b(\d{9})\b/.exec(String(b.text || '') + ' ' + subj) || [])[1] || '';
    const link = (/https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s"'<>]+/i.exec(String(b.text || b.html || '')) || [])[0] || '';
    return {kind: 'gmail', merchant: 'Confirmación de Gmail', code, link: link.slice(0, 600), amount: 0};
  }
  const r = parseMail(text);
  if (r.err) return {kind: 'nolei', merchant: subj || 'Correo sin asunto', from, err: r.err, amount: 0};
  return r;
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, {error: 'solo POST'});
  const domain = mailDomain();
  if (!domain) return json(500, {error: 'Falta la variable MAIL_DOMAIN en Netlify'});
  if (!(await fromForwardEmail(context?.ip))) return json(403, {error: 'origen no permitido'});
  let b; try { b = await req.json(); } catch { return json(400, {error: 'cuerpo inválido'}); }
  const rcpts = [...new Set([b.session?.recipient, ...addrs(b.recipients)].filter(Boolean).map(a => String(a).toLowerCase().trim()))];
  const tokens = rcpts.map(a => (new RegExp('^([a-z0-9]{6,32})@' + domain.replace(/\./g, '\\.') + '$').exec(a) || [])[1]).filter(Boolean);
  const item = readMail(b);
  const id = crypto.createHash('sha256').update(String(b.messageId || b.headers?.['message-id'] || '') + '|' + clip(b.text || b.html, 4000)).digest('hex').slice(0, 20);
  let saved = 0;
  for (const tk of tokens) {
    const box = await getDoc('buzones/' + tk);
    if (!box?.uid) continue;
    const now = Date.now();
    if (await setDoc(`users/${box.uid}/data/in-${id}`, {...item, src: 'correo', at: now, v: 3, kind: item.kind, ts: now}, {onlyNew: true})) saved++;
  }
  // 200 siempre que se procesó (aunque la dirección no exista), para que Forward Email no reintente ni rebote.
  return json(200, {ok: true, saved});
};
