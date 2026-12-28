/* Quincenas · lector de correos del banco. GENERADO desde index.html (bloque «compras detectadas»): no editar aquí,
   cambiar en la app y volver a generarlo para que la app y el servidor lean igual. */
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const pad = n => String(n).padStart(2, '0');
// «Hoy» en hora de Panamá (UTC−5), para cuando el correo no trae fecha.
const today = () => { const d = new Date(Date.now() - 5 * 3600e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const cleanMail = s => String(s || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/[ ​]/g, ' ').replace(/\s+/g, ' ').trim();
const mailAmt = s => { s = String(s).trim(); if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); const n = Number(s); return Number.isFinite(n) && n > 0 ? r2(n) : NaN; };
const titleCase = s => String(s || '').toLowerCase().replace(/(^|[\s\-/.&(])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase()).trim();
// Formatos que la app reconoce. Cada uno: id, banco, test(texto) y parse(texto) → compra o {err}.
const MAIL_FMTS = [
  {
    id: 'bac-compra', bank: 'BAC', label: 'BAC · compras con tarjeta', subj: 'Transaccion Realizada',
    test: t => /terminada en\s*\d{4}/i.test(t) && /detalles del movimiento/i.test(t),
    parse: t => {
      if (!/realizar una compra|compra con tu tarjeta/i.test(t)) return {err: 'Este aviso de BAC no es de una compra. Por ahora solo registro compras.'};
      const card = t.match(/tarjeta\s+([A-Za-zÁÉÍÓÚáéíóú ]{2,20}?)\s+terminada en\s*(\d{4})/i);
      const row = t.match(/Comercio\s+Monto\s+(.+?)\s+(USD|US\$|B\/\.|\$|[A-Z]{3})\s*([\d.,]+\d)/i) || t.match(/Comercio\s*:?\s*(.+?)\s+Monto\s*:?\s*(USD|US\$|B\/\.|\$|[A-Z]{3})\s*([\d.,]+\d)/i);
      const dt = t.match(/(\d{4})[\/-](\d{2})[\/-](\d{2})[\sT-]+(\d{2}):(\d{2})/);
      if (!card || !row) return {err: 'Es un correo de BAC, pero no encontré el comercio, el monto o la tarjeta.'};
      const amount = mailAmt(row[3]);
      if (Number.isNaN(amount)) return {err: 'No pude leer el monto de la compra.'};
      const date = dt ? `${dt[1]}-${dt[2]}-${dt[3]}` : today();
      const cur = /^(USD|US\$|\$|B\/\.)$/i.test(row[2]) ? 'USD' : row[2].toUpperCase();
      return {kind: 'compra', bank: 'BAC', brand: titleCase(card[1]), last4: card[2], merchant: row[1].trim(), amount, cur, date: okDate(date) ? date : today(), time: dt ? `${dt[4]}:${dt[5]}` : ''};
    },
  },
  {
    id: 'sgb-consumo', bank: 'St. Georges Bank', label: 'St. Georges Bank · consumos con tarjeta', subj: 'Notificacion de Transacciones',
    test: t => /tipo de operaci[oó]n/i.test(t) && /n[uú]mero de tarjeta/i.test(t),
    parse: t => {
      const tipo = (t.match(/Tipo de Operaci[oó]n\s*:?\s*(.+?)\s+(?:Monto|N[uú]mero de Tarjeta|Comercio|Fecha)\b/i) || [])[1] || '';
      if (!/consumo|compra/i.test(tipo)) return {err: `Este aviso de St. Georges es de «${tipo || 'otra operación'}», no de un consumo. Por ahora solo registro compras.`};
      const m = t.match(/Monto\s*:?\s*(USD|US\$|\$|B\/\.)?\s*([\d.,]+\d)/i), card = t.match(/N[uú]mero de Tarjeta\s*:?\s*(\d)\d{3}[\sX*•-]+(?:[X*•]{4}[\sX*•-]+)*(\d{4})\b/i);
      const com = t.match(/Comercio\s*:?\s*(.+?)(?:\s+(?:Si usted no|Fecha y hora|Tipo de Operaci|Monto\s*:|N[uú]mero de Tarjeta)|$)/i);
      const dt = t.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])?\.?\s?M?/i);
      if (!m || !card || !com) return {err: 'Es un correo de St. Georges, pero no encontré el comercio, el monto o la tarjeta.'};
      const amount = mailAmt(m[2]); if (Number.isNaN(amount)) return {err: 'No pude leer el monto del consumo.'};
      let date = today(), time = '';
      if (dt) { let [d, mo] = [Number(dt[1]), Number(dt[2])]; if (mo > 12 && d <= 12) [d, mo] = [mo, d]; let h = Number(dt[4]); if (dt[6]) { const pm = /p/i.test(dt[6]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; } const iso = `${dt[3]}-${pad(mo)}-${pad(d)}`; if (okDate(iso)) date = iso; time = `${pad(h)}:${dt[5]}`; }
      const brand = {4: 'Visa', 5: 'Mastercard', 2: 'Mastercard', 3: 'Amex'}[card[1]] || 'Tarjeta';
      return {kind: 'compra', bank: 'St. Georges Bank', brand, last4: card[2], merchant: com[1].trim(), amount, cur: !m[1] || /^(USD|US\$|\$|B\/\.)$/i.test(m[1]) ? 'USD' : m[1].toUpperCase(), date, time};
    },
  },
  {
    // 4.16: aviso de compra con tarjeta de Davivienda (asunto «Davivienda Alertas Panama»). Con tarjeta débito la compra sale
    // de la cuenta asociada: se registra como débito de esa cuenta (como los ACH), o de la tarjeta si el correo no trae la cuenta.
    id: 'dav-tarjeta', bank: 'Davivienda', label: 'Davivienda · compras con tarjeta', subj: 'Davivienda Alertas',
    test: t => /davivienda/i.test(t) && /tarjeta\s+(?:d[eé]bito|cr[eé]dito)\s+terminada en/i.test(t),
    parse: t => {
      const card = t.match(/tarjeta\s+(d[eé]bito|cr[eé]dito)\s+terminada en\s*\(?\s*[*xX•·.]*\s*(\d{4})/i), acc = t.match(/cuenta asociada\s*:?\s*[*xX•·.]*\s*(\d{4})/i);
      const m = t.match(/Monto de la transacci[oó]n\s*:?\s*(USD|US\$|\$|B\/\.)?\s*([\d.,]+\d)/i), mon = t.match(/Moneda\s*:?\s*(USD|US\$|\$|B\/\.|[A-Z]{3})\b/i);
      const com = t.match(/Nombre del comercio\s*:?\s*(.+?)\s+(?:Monto de la transacci|Moneda\s*:|Fecha y hora|Ciudad y pa)/i), marca = t.match(/Tipo de tarjeta\s*(?:\(marca\))?\s*:?\s*([A-Za-z ]{2,20}?)\s+(?:N[uú]mero de cuenta|Nombre del comercio|Monto)/i);
      const dt = t.match(/(\d{2})\s*-\s*(\d{2})\s*-\s*(\d{4})\s+(\d{2}):(\d{2})/);
      if (!card || !m) return {err: 'Es un correo de Davivienda, pero no encontré la tarjeta o el monto.'};
      const amount = mailAmt(m[2]); if (Number.isNaN(amount)) return {err: 'No pude leer el monto de la compra.'};
      const iso = dt ? `${dt[3]}-${dt[2]}-${dt[1]}` : '', c = m[1] || (mon && mon[1]) || '', deb = /d[eé]bito/i.test(card[1]);
      const base = {bank: 'Davivienda', merchant: com ? com[1].trim() : 'Compra Davivienda', amount, cur: !c || /^(USD|US\$|\$|B\/\.)$/i.test(c) ? 'USD' : c.toUpperCase(), date: okDate(iso) ? iso : today(), time: dt ? `${dt[4]}:${dt[5]}` : ''};
      if (deb) return {kind: 'debito', brand: 'Cuenta', last4: acc ? acc[1] : card[2], ...base};
      return {kind: 'compra', brand: marca ? titleCase(marca[1]) : 'Tarjeta', last4: card[2], ...base};
    },
  },
  {
    id: 'dav-debito', bank: 'Davivienda', label: 'Davivienda · retiros y débitos de cuenta', subj: 'Alertas Davivienda',
    test: t => /davivienda/i.test(t) && /cuenta terminada en/i.test(t),
    parse: t => {
      const deb = /retiro|d[eé]bito|compra|pago/i.test((t.match(/ha realizado (?:un|una)\s+(.+?)\s+en su cuenta/i) || [])[1] || '');
      if (!deb) return {err: 'Este aviso de Davivienda no es de un retiro o débito. Por ahora solo registro lo que sale de tu cuenta.'};
      const acc = t.match(/cuenta terminada en\s*[*xX•·.]*\s*(\d{4})/i), m = t.match(/monto de\s*(USD|US\$|\$|B\/\.)?\s*([\d.,]+\d)/i);
      const dt = t.match(/(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})/), con = t.match(/en concepto de\s+(.+?)(?:\s+Si no reconoce|\.\s|\.?$)/i);
      if (!acc || !m) return {err: 'Es un correo de Davivienda, pero no encontré la cuenta o el monto.'};
      const amount = mailAmt(m[2]); if (Number.isNaN(amount)) return {err: 'No pude leer el monto.'};
      const iso = dt ? `${dt[3]}-${dt[2]}-${dt[1]}` : '';
      return {kind: 'debito', bank: 'Davivienda', brand: 'Cuenta', last4: acc[1], merchant: con ? con[1].trim() : 'Débito Davivienda', amount, cur: !m[1] || /^(USD|US\$|\$|B\/\.)$/i.test(m[1]) ? 'USD' : m[1].toUpperCase(), date: okDate(iso) ? iso : today(), time: dt ? `${dt[4]}:${dt[5]}` : ''};
    },
  },
];
function parseMail(raw) {
  const t = cleanMail(raw);
  if (!t) return {err: 'Pega el texto del correo.'};
  const f = MAIL_FMTS.find(x => x.test(t));
  if (!f) return {err: `No reconocí este correo. Por ahora leo: ${MAIL_FMTS.map(m => m.label).join('; ')}.`};
  const r = f.parse(t);
  return r.err ? r : {...r, fmt: f.id};
}
export {MAIL_FMTS, parseMail, cleanMail, titleCase};
