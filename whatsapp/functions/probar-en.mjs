/* Prueba en vivo de una conversación en inglés (Cloud Shell):
   T=$(gcloud auth print-access-token) node probar-en.mjs */
import { atender, usarIA, promptIA, ESQUEMA_IA, detectarIdioma, monedaCliente, conEquivalente } from './bot.js';
const MODELO = process.env.CS_MODELO || 'gemini-3-flash-preview', T = process.env.T, PROY = 'nexora-pos-4bc3b';
const SISTEMA_TRAD = (await import('./index.js').catch(() => null))?.SISTEMA_TRAD;
const ESQ_TRAD = { type: 'OBJECT', properties: { t: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['t'] };
async function gem(sistema, mensaje, esquema, nivel = 'low', maxTok = 2048) {
  const r = await fetch(`https://aiplatform.googleapis.com/v1/projects/${PROY}/locations/global/publishers/google/models/${MODELO}:generateContent`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + T, 'Content-Type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] }, contents: [{ role: 'user', parts: [{ text: mensaje }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTok, responseMimeType: 'application/json', responseSchema: esquema, thinkingConfig: { thinkingLevel: nivel } } }) });
  const j = await r.json(); if (!r.ok || !j.candidates) { console.log('   Gemini:', r.status, JSON.stringify(j).slice(0, 300)); throw new Error('gemini'); }
  if (j.candidates[0].finishReason !== 'STOP') console.log('   finishReason:', j.candidates[0].finishReason, JSON.stringify(j.usageMetadata));
  return JSON.parse((j.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join(''));
}
async function traducir(resp) {
  const items = []; const add = (v, max, set) => { if (v && String(v).trim()) items.push({ s: String(v), max, set }); };
  for (const m of resp) { add(m.texto, 4096, x => m.texto = x); (m.botones || []).forEach(b => add(b.titulo, 20, x => b.titulo = x)); if (m.boton) add(m.boton, 20, x => m.boton = x);
    (m.secciones || []).forEach(sc => { add(sc.titulo, 24, x => sc.titulo = x); sc.filas.forEach(f => { add(f.titulo, 24, x => f.titulo = x); add(f.desc, 72, x => f.desc = x); }); }); }
  const t0 = Date.now(); const res = await gem(SISTEMA_TRAD, JSON.stringify(items.map(({ s, max }) => ({ s, max }))), ESQ_TRAD, 'minimal', 8192); console.log('   traducción:', Date.now() - t0, 'ms,', items.length, 'textos');
  items.forEach((it, i) => it.set(String(res.t[i]).slice(0, it.max)));
}
const disp = await fetch('https://countrysuitesbaq.com/disponibilidad.json').then(r => r.json()).then(j => j.apartamentos).catch(() => null);
const tel = process.argv[2] || '13475550123';
const turnos = process.argv.slice(3).length ? process.argv.slice(3) : ['Hi! Do you have an apartment for Carnival? We are 6 friends from New York', 'February 5 to 10', '#1'];
let ses = null, ultima = [];
for (const t of turnos) {
  const e = t.startsWith('#') ? { tel, opcion: (ultima.find(m => m.secciones)?.secciones[0].filas[Number(t.slice(1)) - 1] || ultima.find(m => m.botones)?.botones[Number(t.slice(1)) - 1] || {}).id } : { tel, texto: t };
  const idioma = e.texto ? detectarIdioma(e.texto, ses?.idioma) : (ses?.idioma || 'es');
  let modo = usarIA(e, ses, Date.now()); if (idioma === 'en' && modo === 'si_falla') modo = 'primero';
  let r;
  const t0 = Date.now();
  if (modo === 'primero') { const ia = await gem(...Object.values(promptIA({ texto: e.texto, sesion: ses, idioma })), ESQUEMA_IA).catch(() => null); console.log('   IA:', JSON.stringify(ia)); r = atender({ entrada: ia ? { ...e, ia } : e, sesion: ses, disp }); }
  else { r = atender({ entrada: e, sesion: ses, disp }); if (modo === 'si_falla' && r.dudoso) { const ia = await gem(...Object.values(promptIA({ texto: e.texto, sesion: ses, idioma })), ESQUEMA_IA); r = atender({ entrada: { ...e, ia }, sesion: ses, disp }); } }
  r.respuestas.forEach(m => { if (m.texto) m.texto = conEquivalente(m.texto, monedaCliente(tel, idioma)); });
  if (idioma === 'en') await traducir(r.respuestas);
  ses = { ...r.sesion, idioma, hist: [...(ses?.hist || []), { r: 'c', t: e.texto || '[opción ' + e.opcion + ']' }, ...r.respuestas.map(m => ({ r: 'a', t: m.texto }))].slice(-14) };
  ultima = r.respuestas;
  console.log(`\n>>> ${t}   [${idioma}, ${modo || 'fijo'}, ${Date.now() - t0} ms]`);
  for (const m of r.respuestas) {
    console.log('  ' + m.texto.replace(/\n/g, '\n  '));
    if (m.botones) console.log('  [botones] ' + m.botones.map(b => b.titulo).join(' | '));
    if (m.secciones) console.log('  [' + m.boton + '] ' + m.secciones.map(s => s.titulo + ': ' + s.filas.map(f => f.titulo + (f.desc ? ' (' + f.desc + ')' : '')).join(' | ')).join(' / '));
  }
}
