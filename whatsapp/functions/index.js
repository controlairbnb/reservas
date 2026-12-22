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
import { atender, usarIA, promptIA, ESQUEMA_IA, detectarIdioma, monedaCliente, conEquivalente } from './bot.js';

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

/* ---------- Gemini (Vertex AI) con la cuenta de servicio de la función: sin claves guardadas ---------- */
const PROYECTO = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'nexora-pos-4bc3b';
export const MODELO_IA = process.env.CS_MODELO || 'gemini-2.5-flash';
let TOKEN = { v: '', hasta: 0 };
async function tokenGoogle() {
  if (TOKEN.v && Date.now() < TOKEN.hasta - 60000) return TOKEN.v;
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
  const j = await r.json();
  TOKEN = { v: j.access_token, hasta: Date.now() + (j.expires_in || 0) * 1000 };
  return TOKEN.v;
}
export function cuerpoIA({ sistema, mensaje }, modelo = MODELO_IA, esquema = ESQUEMA_IA, nivel = 'low', maxTokens = 2048) {
  return {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: [{ role: 'user', parts: [{ text: mensaje }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens, responseMimeType: 'application/json', responseSchema: esquema,
      ...(/2\.5/.test(modelo) ? { thinkingConfig: { thinkingBudget: 0 } } : /gemini-3/.test(modelo) ? { thinkingConfig: { thinkingLevel: nivel } } : {}) },
  };
}
async function gemini(cuerpo, etiqueta) {
  const t0 = Date.now();
  try {
    const ctrl = new AbortController(); const reloj = setTimeout(() => ctrl.abort(), 9000);
    const r = await fetch(`https://aiplatform.googleapis.com/v1/projects/${PROYECTO}/locations/global/publishers/google/models/${MODELO_IA}:generateContent`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + await tokenGoogle(), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo), signal: ctrl.signal,
    });
    clearTimeout(reloj);
    if (!r.ok) { logger.warn('Gemini respondió ' + r.status + ' (' + etiqueta + ')', (await r.text().catch(() => '')).slice(0, 600)); return null; }
    const j = await r.json();
    const out = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map(x => x.text || '').join('');
    const res = JSON.parse(out);
    logger.info(etiqueta, { ms: Date.now() - t0, accion: res.accion });
    return res;
  } catch (e) { logger.warn('Gemini no respondió a tiempo o falló (' + etiqueta + ')', String(e), Date.now() - t0); return null; }
}
const consultarIA = (texto, sesion, ahoraMs, idioma) => gemini(cuerpoIA(promptIA({ texto, sesion, ahoraMs, idioma })), 'IA');

/* ---------- respuestas en inglés: se traducen al final, con los mismos límites de WhatsApp ---------- */
export const ESQUEMA_TRAD = { type: 'OBJECT', properties: { t: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['t'] };
export const SISTEMA_TRAD = `You translate WhatsApp messages from a short-stay apartment business in Barranquilla, Colombia (Country Suites) from Spanish into natural, warm, concise English for a guest.
Rules:
- You receive a JSON array of items {s, max}. Return {"t": [...]} with exactly one translation per item, same order.
- Keep WhatsApp formatting exactly: *bold*, line breaks, bullets (•), emojis, URLs, codes and numbers.
- "Apartamento 4" -> "Apartment 4"; "Apartaestudio 5B" -> "Studio 5B". Keep building names (Caridi, Blue 75).
- Amounts like "$161.000 COP (≈ US$46)" are Colombian pesos: write "COP 161,000 (≈ US$46)". Never change the numbers.
- When a message gives opening hours, say they are Colombia time.
- Each translation must not exceed its "max" characters. Button and menu titles must stay short.
- The keyword *asesor* (what the guest types to reach a person) must become *agent*.
- If an item is already in English, return it unchanged.`;
export async function traducir(respuestas) {
  const items = [];
  const add = (v, max, set) => { if (v && String(v).trim()) items.push({ s: String(v), max, set }); };
  for (const m of respuestas) {
    add(m.texto, 4096, x => { m.texto = x; });
    (m.botones || []).forEach(b => add(b.titulo, 20, x => { b.titulo = x; }));
    if (m.boton) add(m.boton, 20, x => { m.boton = x; });
    (m.secciones || []).forEach(sc => {
      add(sc.titulo, 24, x => { sc.titulo = x; });
      (sc.filas || []).forEach(f => { add(f.titulo, 24, x => { f.titulo = x; }); add(f.desc, 72, x => { f.desc = x; }); });
    });
  }
  if (!items.length) return respuestas;
  // Los textos fijos del bot se repiten mucho: se guardan ya traducidos para responder más rápido
  const clave = it => crypto.createHash('sha1').update(it.max + '|' + it.s).digest('hex');
  const refs = items.map(it => db.collection('cs_traducciones').doc(clave(it)));
  let guardadas = [];
  try { guardadas = await db.getAll(...refs); } catch (e) { logger.warn('Caché de traducciones no disponible', String(e)); }
  const faltan = [];
  items.forEach((it, i) => { const g = guardadas[i]; if (g && g.exists && g.get('en')) it.set(String(g.get('en')).slice(0, it.max)); else faltan.push(i); });
  if (!faltan.length) return respuestas;
  const res = await gemini(cuerpoIA({ sistema: SISTEMA_TRAD, mensaje: JSON.stringify(faltan.map(i => ({ s: items[i].s, max: items[i].max }))) }, MODELO_IA, ESQUEMA_TRAD, 'minimal', 8192), 'Traducción');
  if (!res || !Array.isArray(res.t) || res.t.length !== faltan.length) return respuestas;   // si falla, sale en español
  const lote = db.batch();
  faltan.forEach((i, k) => {
    const x = String(res.t[k] || '').trim(); if (!x) return;
    items[i].set(x.slice(0, items[i].max));
    if (items[i].s.length < 1500) lote.set(refs[i], { es: items[i].s, en: x.slice(0, items[i].max), creado: Date.now() });
  });
  lote.commit().catch(e => logger.warn('No se guardó la caché de traducciones', String(e)));
  return respuestas;
}

/* ---------- un mensaje de un cliente ---------- */
const SES = clave => db.collection('cs_waSesiones').doc(String(clave).replace(/[^A-Za-z0-9._-]/g, ''));
async function atenderCliente(e) {
  const ref = SES(e.clave);
  const snap = await ref.get();
  const sesion = snap.exists ? snap.data() : null;
  if (e.id && sesion && (sesion.vistos || []).includes(e.id)) return [];           // YCloud reintentó el mismo aviso
  const ahora = Date.now(), disp = await disponibilidad();
  const idioma = e.texto ? detectarIdioma(e.texto, sesion && sesion.idioma) : ((sesion && sesion.idioma) || 'es');
  let modo = usarIA(e, sesion, ahora);
  if (idioma === 'en' && modo === 'si_falla') modo = 'primero';                    // las fechas en inglés las entiende la IA
  let r;
  if (modo === 'primero') {
    const ia = await consultarIA(e.texto, sesion, ahora, idioma);
    r = atender({ entrada: ia ? { ...e, ia } : e, sesion, ahoraMs: ahora, disp });
  } else {
    r = atender({ entrada: e, sesion, ahoraMs: ahora, disp });
    if (modo === 'si_falla' && r.dudoso) {
      const ia = await consultarIA(e.texto, sesion, ahora, idioma);
      if (ia) r = atender({ entrada: { ...e, ia }, sesion, ahoraMs: ahora, disp });
    }
  }
  const moneda = monedaCliente(e.tel, idioma);
  if (r.solicitud) {
    const codigoTxt = idioma === 'en' ? 'Your request code' : 'Código de tu solicitud';
    r.codigoTxt = codigoTxt;
    if (idioma === 'en') r.solicitud.mensaje = ('Cliente escribe en inglés: contestarle en inglés. ' + (r.solicitud.mensaje || '')).trim().slice(0, 500);
  }
  r.respuestas.forEach(m => { if (m.texto) m.texto = conEquivalente(m.texto, moneda); });
  if (idioma === 'en') await traducir(r.respuestas);
  const dijo = e.texto ? [{ r: 'c', t: String(e.texto).slice(0, 400) }] : e.opcion ? [{ r: 'c', t: '[eligió la opción ' + e.opcion + ']' }] : [];
  const hist = [...((sesion && sesion.hist) || []), ...dijo, ...r.respuestas.map(m => ({ r: 'a', t: String(m.texto || '').slice(0, 400) }))].slice(-14);
  const nueva = { ...r.sesion, idioma, hist, vistos: [...((sesion && sesion.vistos) || []), e.id].filter(Boolean).slice(-20) };
  await ref.set(nueva);
  if (r.solicitud) {
    const codigo = await guardarSolicitud(r.solicitud);
    await db.collection('cs_solicitudes').add({ ...r.solicitud, codigo: codigo || '', guardadaEnPagina: !!codigo, creado: Date.now() });
    if (codigo && r.respuestas.length) r.respuestas[r.respuestas.length - 1].texto += `\n\n${r.codigoTxt || 'Código de tu solicitud'}: *${codigo}*`;
  }
  if (r.lead) await db.collection('cs_leads').add({ ...r.lead, idioma, creado: Date.now() });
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
      const texto = String((m.text && m.text.body) || '').slice(0, 400);
      const hist = [...((snap.exists && snap.get('hist')) || []), ...(texto ? [{ r: 'a', t: '(persona del equipo) ' + texto }] : [])].slice(-14);
      await ref.set({ ...r.sesion, idioma: (snap.exists && snap.get('idioma')) || 'es', hist, vistos: (snap.exists && snap.get('vistos')) || [] });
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
