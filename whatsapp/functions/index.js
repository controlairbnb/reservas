/* =====================================================================
   Country Suites · función de Firebase que conecta WhatsApp (YCloud) con el asistente
   - countrysuiteswa: recibe los avisos de YCloud del número 300 820 8980 (coexistencia:
     la app WhatsApp Business del celular sigue funcionando) y responde con bot.js.
   - Es un codebase aparte ("countrysuites"): desplegarlo nunca toca el asistente de Imperial.
   - Las sesiones se guardan en la colección cs_waSesiones de este proyecto.
   - Cada solicitud de reserva se guarda en la colección "solicitudes" del Firebase de la
     página (controlairbnb), igual que las que llegan desde countrysuitesbaq.com.
   ===================================================================== */
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import { atender } from './bot.js';

initializeApp();
const db = getFirestore();

const CS_YC_API_KEY = defineSecret('CS_YC_API_KEY');               // API key de la cuenta de YCloud de Country Suites
const CS_YC_WEBHOOK_SECRET = defineSecret('CS_YC_WEBHOOK_SECRET'); // secreto del webhook de YCloud de Country Suites
const YC = 'https://api.ycloud.com/v2';
const NUMERO = '573008208980';                                       // solo se atiende este número
const DISP_URL = 'https://countrysuitesbaq.com/disponibilidad.json';
const PAGINA_FB = { proyecto: 'controlairbnb', clave: 'AIzaSyAHs9ARJMMKEP_GlPapHQzePInvXGV3jto' }; // clave web pública de la página
const digitos = s => String(s || '').replace(/\D/g, '');

/* ---------- mensajes en formato de WhatsApp (YCloud usa el mismo de Meta) ---------- */
/* destino: { tel, uid }. Con número se usa "to"; si el cliente usa nombre de usuario de WhatsApp
   (sin número visible) se usa "recipient" con su identificador (BSUID). */
export function aYCloud(destino, m) {
  const tel = digitos(destino && destino.tel);
  const base = { from: '+' + NUMERO, ...(tel ? { to: '+' + tel } : { recipient: destino.uid }) };
  if (m.tipo === 'pedirTelefono') return { ...base, type: 'interactive', interactive: { type: 'request_contact_info', body: { text: m.texto.slice(0, 1024) }, action: { name: 'request_contact_info' } } };
  if (m.tipo === 'botones') return { ...base, type: 'interactive', interactive: { type: 'button', body: { text: m.texto.slice(0, 1024) }, action: { buttons: m.botones.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: b.titulo.slice(0, 20) } })) } } };
  if (m.tipo === 'lista') return { ...base, type: 'interactive', interactive: { type: 'list', body: { text: m.texto.slice(0, 4096) }, action: { button: m.boton.slice(0, 20), sections: m.secciones.map(s => ({ title: s.titulo.slice(0, 24), rows: s.filas.slice(0, 10).map(f => ({ id: f.id, title: f.titulo.slice(0, 24), ...(f.desc ? { description: f.desc.slice(0, 72) } : {}) })) })) } } };
  return { ...base, type: 'text', text: { body: m.texto.slice(0, 4096), preview_url: false } };
}
async function llamarYC(ruta, body) {
  const r = await fetch(YC + ruta, { method: 'POST', headers: { 'X-API-Key': CS_YC_API_KEY.value().trim(), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) logger.error('YCloud respondió ' + r.status + ' en ' + ruta, await r.text().catch(() => ''));
  return r.ok;
}

/* YCloud-Signature: t=<segundos>,s=<hex de HMAC-SHA256("t.cuerpo")> */
export function firmaOk(raw, cabecera, secreto, ahora = Date.now()) {
  if (!raw || !cabecera || !secreto) return false;
  const partes = String(cabecera).split(',').map(x => x.trim().split('='));
  const t = (partes.find(([k]) => k === 't') || [])[1], firmas = partes.filter(([k]) => k === 's').map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || Math.abs(Math.floor(ahora / 1000) - Number(t)) > 600) return false;
  const esperada = crypto.createHmac('sha256', secreto).update(t + '.').update(raw).digest();
  return firmas.some(f => /^[a-f0-9]{64}$/i.test(f || '') && crypto.timingSafeEqual(esperada, Buffer.from(f, 'hex')));
}

/* ---------- disponibilidad publicada por la página (se lee cada 5 minutos como máximo) ---------- */
let DISP = { datos: null, hora: 0 };
async function disponibilidad() {
  if (Date.now() - DISP.hora < 300000) return DISP.datos;
  try {
    const r = await fetch(DISP_URL + '?t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache' } });
    const j = r.ok ? await r.json() : null;
    DISP = { datos: j && j.apartamentos && Object.keys(j.apartamentos).length ? j.apartamentos : null, hora: Date.now() };
  } catch (e) { logger.warn('No pude leer la disponibilidad', String(e)); DISP.hora = Date.now(); }
  return DISP.datos;
}

/* ---------- guardar la solicitud en el Firebase de la página (mismas reglas que la web) ---------- */
function valorFS(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}
async function guardarSolicitud(sol) {
  const nombre = `projects/${PAGINA_FB.proyecto}/databases/(default)/documents/solicitudes/` + crypto.randomBytes(10).toString('hex');
  const fields = Object.fromEntries(Object.entries(sol).map(([k, v]) => [k, valorFS(v)]));
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PAGINA_FB.proyecto}/databases/(default)/documents:commit?key=${PAGINA_FB.clave}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ update: { name: nombre, fields }, currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'creado', setToServerValue: 'REQUEST_TIME' }] }] }),
  });
  if (!r.ok) { logger.error('No se guardó la solicitud', r.status, await r.text().catch(() => '')); return null; }
  return nombre.split('/').pop().slice(0, 6).toUpperCase();
}

/* ---------- un mensaje de un cliente ---------- */
const SES = clave => db.collection('cs_waSesiones').doc(String(clave).replace(/[^A-Za-z0-9._-]/g, ''));
async function atenderCliente(e) {
  const ref = SES(e.clave);
  const snap = await ref.get();
  const sesion = snap.exists ? snap.data() : null;
  if (e.id && sesion && (sesion.vistos || []).includes(e.id)) return [];           // YCloud reintentó el mismo aviso
  const r = atender({ entrada: e, sesion, ahoraMs: Date.now(), disp: await disponibilidad() });
  const nueva = { ...r.sesion, vistos: [...((sesion && sesion.vistos) || []), e.id].filter(Boolean).slice(-20) };
  await ref.set(nueva);
  if (r.solicitud) {
    const codigo = await guardarSolicitud(r.solicitud);
    await db.collection('cs_solicitudes').add({ ...r.solicitud, codigo: codigo || '', guardadaEnPagina: !!codigo, creado: Date.now() });
    if (codigo && r.respuestas.length) r.respuestas[r.respuestas.length - 1].texto += `\n\nCódigo de tu solicitud: *${codigo}*`;
  }
  if (r.lead) await db.collection('cs_leads').add({ ...r.lead, creado: Date.now() });
  for (const m of r.respuestas) {
    const ok = await llamarYC('/whatsapp/messages/sendDirectly', aYCloud(e, m));
    if (!ok && m.tipo !== 'texto') await llamarYC('/whatsapp/messages/sendDirectly', aYCloud(e, { tipo: 'texto', texto: m.texto }));  // respaldo: el mismo texto sin botones
  }
  return r.respuestas;
}

export function entrada(m) {
  const cp = m.customerProfile || {};
  const tel = digitos(m.from), uid = String(m.fromUserId || '');
  const e = { tel, uid, clave: uid || tel, id: m.wamid || m.id, usuario: cp.username || '', perfil: /\p{L}/u.test(cp.name || '') ? cp.name : '' };
  if (m.type === 'text') e.texto = (m.text && m.text.body) || '';
  else if (m.type === 'interactive') { const r = m.interactive && (m.interactive.button_reply || m.interactive.list_reply); e.opcion = r ? r.id : ''; }
  else if (m.type === 'button') e.texto = (m.button && m.button.text) || '';
  else if (m.type === 'contacts') { const c = (m.contacts || [])[0] || {}; const ph = (c.phones || [])[0] || {}; e.contacto = ph.phone || ph.wa_id || ''; e.texto = ''; }
  else e.texto = '';
  return e;
}

/* Bienvenida y ausencia automáticas de la app WhatsApp Business: no son una persona contestando. */
export const esAutomatico = t => /^[^a-z]*hola[^a-z]+gracias por escribir a\W*country suites/.test(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

export async function procesar(ev) {
  if (ev.type === 'whatsapp.inbound_message.received') {
    const m = ev.whatsappInboundMessage || {};
    if (digitos(m.to) !== NUMERO) return;
    const e = entrada(m);
    if (!e.clave) return;
    if (!e.texto && !e.opcion) e.texto = '';                                           // audio, foto, ubicación: se trata como saludo
    const r = await atenderCliente(e);
    if (m.id && r.length) llamarYC(`/whatsapp/inboundMessages/${encodeURIComponent(m.id)}/markAsRead`).catch(() => {});
  } else if (ev.type === 'whatsapp.smb.message.echoes') {                              // alguien respondió desde la app del celular
    const m = ev.whatsappMessage || {};
    const clave = String(m.toUserId || '') || digitos(m.to);
    if (digitos(m.from) === NUMERO && clave && !esAutomatico(m.text && m.text.body)) {
      const ref = SES(clave), snap = await ref.get();
      const r = atender({ entrada: { tel: digitos(m.to), eco: true }, sesion: snap.exists ? snap.data() : null, ahoraMs: Date.now() });
      await ref.set({ ...r.sesion, vistos: (snap.exists && snap.get('vistos')) || [] });
    }
  }
}

export const countrysuiteswa = onRequest({ region: 'us-central1', secrets: [CS_YC_API_KEY, CS_YC_WEBHOOK_SECRET], memory: '256MiB', timeoutSeconds: 60, maxInstances: 5, invoker: 'public' }, async (req, res) => {
  if (req.method === 'GET') return res.status(200).send('Country Suites · asistente de WhatsApp');
  if (req.method !== 'POST') return res.sendStatus(405);
  if (!firmaOk(req.rawBody, req.get('ycloud-signature'), CS_YC_WEBHOOK_SECRET.value().trim())) { logger.warn('Aviso de YCloud con firma inválida: se ignora'); return res.sendStatus(401); }
  try { await procesar(req.body || {}); } catch (e) { logger.error(e); }
  res.sendStatus(200);
});
