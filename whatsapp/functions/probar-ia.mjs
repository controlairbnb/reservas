// Prueba la IA real desde Cloud Shell: T=$(gcloud auth print-access-token) node probar-ia.mjs gemini-3-flash-preview
import { promptIA, ESQUEMA_IA, limpiarIA, ahoraBog } from './bot.js';
const modelo = process.argv[2] || 'gemini-3-flash-preview';
const P = 'nexora-pos-4bc3b';
const casos = [
  ['¿aceptan mascotas? y tienen parqueadero?', { paso: 'nuevo' }],
  ['quiero el del jacuzzi desde el viernes 8 de enero hasta el lunes, somos 5', { paso: 'menu' }],
  ['me voy a operar el 12 de enero y necesito quedarme 10 días con mi mamá', { paso: 'menu' }],
  ['el puente de reyes', { paso: 'fechas' }],
];
for (const [texto, sesion] of casos) {
  const { sistema, mensaje } = promptIA({ texto, sesion, ahoraMs: Date.now() });
  const cfg = { temperature: 0.4, maxOutputTokens: 2048, responseMimeType: 'application/json', responseSchema: ESQUEMA_IA,
    ...(/2\.5/.test(modelo) ? { thinkingConfig: { thinkingBudget: 0 } } : /gemini-3/.test(modelo) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) };
  const t0 = Date.now();
  const r = await fetch(`https://aiplatform.googleapis.com/v1/projects/${P}/locations/global/publishers/google/models/${modelo}:generateContent`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + process.env.T, 'Content-Type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] }, contents: [{ role: 'user', parts: [{ text: mensaje }] }], generationConfig: cfg }) });
  const j = await r.json();
  const out = ((j.candidates?.[0]?.content?.parts) || []).map(x => x.text || '').join('');
  let ia = null; try { ia = limpiarIA(JSON.parse(out), ahoraBog(Date.now()).fecha); } catch {}
  console.log(`\n[${Date.now() - t0} ms] ${texto}\n  ->`, r.ok ? (ia ? JSON.stringify(ia) : 'NO JSON (' + (j.candidates?.[0]?.finishReason) + '): ' + out.slice(0, 200)) : JSON.stringify(j).slice(0, 300));
}
