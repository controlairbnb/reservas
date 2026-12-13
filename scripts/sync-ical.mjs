// Lee los calendarios iCal de Airbnb y escribe disponibilidad.json
// con las noches ocupadas de cada apartamento.
//
// Solo guarda fechas. Los calendarios de Airbnb traen datos de la reserva
// (enlace y últimos dígitos del teléfono del huésped) y nada de eso se publica.
//
// Variables de entorno:
//   ICAL_URLS  JSON con el enlace de exportación de cada apartamento, ej.
//              {"4":"https://www.airbnb.com.co/calendar/ical/123.ics?s=abc", "4B":"..."}
//   PREV_URL   (opcional) disponibilidad.json publicada antes. Si un calendario
//              falla, se conservan sus fechas anteriores en vez de mostrarlo libre.

import { writeFile } from "node:fs/promises";

const SALIDA = process.argv[2] || "disponibilidad.json";
const DIA = 864e5;

const hoyBogota = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const aUTC = iso => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const deUTC = ms => new Date(ms).toISOString().slice(0, 10);
const sumar = (iso, n) => deUTC(aUTC(iso) + n * DIA);

// "20261210" o "20261210T150000Z" -> "2026-12-10" (en hora de Bogotá si trae hora)
function fechaICal(valor) {
  const v = valor.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h) return `${y}-${mo}-${d}`;
  if (z) {
    const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - 5 * 3600e3; // UTC -> Bogotá (UTC-5, sin horario de verano)
    return deUTC(ms);
  }
  return `${y}-${mo}-${d}`;
}

export function leerICal(texto) {
  // Une las líneas partidas (las que empiezan con espacio o tabulación).
  const lineas = texto.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const rangos = [];
  let ev = null;
  for (const linea of lineas) {
    if (linea === "BEGIN:VEVENT") { ev = {}; continue; }
    if (linea === "END:VEVENT") {
      if (ev && ev.inicio) {
        const fin = ev.fin && ev.fin > ev.inicio ? ev.fin : sumar(ev.inicio, 1);
        rangos.push([ev.inicio, fin]);
      }
      ev = null;
      continue;
    }
    if (!ev) continue;
    const i = linea.indexOf(":");
    if (i < 0) continue;
    const clave = linea.slice(0, i).split(";")[0].toUpperCase();
    const valor = linea.slice(i + 1);
    if (clave === "DTSTART") ev.inicio = fechaICal(valor);
    if (clave === "DTEND") ev.fin = fechaICal(valor);
  }
  return rangos;
}

export function unir(rangos, desde) {
  const r = rangos.filter(x => x[1] > desde).map(x => [x[0] < desde ? desde : x[0], x[1]]).sort((a, b) => a[0] < b[0] ? -1 : 1);
  const out = [];
  for (const x of r) {
    const u = out[out.length - 1];
    if (u && x[0] <= u[1]) { if (x[1] > u[1]) u[1] = x[1]; }
    else out.push([x[0], x[1]]);
  }
  return out;
}

async function traer(url, intentos = 3) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (calendario de reservas)" }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const t = await r.text();
      if (!t.includes("BEGIN:VCALENDAR")) throw new Error("respuesta sin calendario");
      return t;
    } catch (e) {
      ultimo = e;
      await new Promise(res => setTimeout(res, 2000 * (i + 1)));
    }
  }
  throw ultimo;
}

async function principal() {
  let urls = {};
  try { urls = JSON.parse(process.env.ICAL_URLS || "{}"); }
  catch { console.error("ICAL_URLS no es un JSON válido. Revisa el secreto en GitHub."); process.exitCode = 1; }

  let previo = {};
  if (process.env.PREV_URL) {
    try {
      const r = await fetch(process.env.PREV_URL, { signal: AbortSignal.timeout(15000) });
      if (r.ok) previo = (await r.json()).apartamentos || {};
    } catch { /* primera publicación o sitio caído: no pasa nada */ }
  }

  const desde = sumar(hoyBogota(), -1);
  const apartamentos = {};
  const conError = [];
  for (const [apto, url] of Object.entries(urls)) {
    try {
      const rangos = unir(leerICal(await traer(url)), desde);
      apartamentos[apto] = rangos;
      console.log(`Apartamento ${apto}: ${rangos.length} bloques ocupados`);
    } catch (e) {
      conError.push(apto);
      if (previo[apto]) apartamentos[apto] = unir(previo[apto], desde);
      console.warn(`Apartamento ${apto}: no se pudo leer el calendario (${e.message}). ${previo[apto] ? "Se conservan las fechas anteriores." : "Quedará como \"Consultar\"."}`);
    }
  }

  const datos = { actualizado: new Date().toISOString(), apartamentos };
  if (conError.length) datos.sinActualizar = conError;
  await writeFile(SALIDA, JSON.stringify(datos, null, 1) + "\n");
  console.log(`Listo: ${SALIDA} con ${Object.keys(apartamentos).length} apartamentos.`);
}

if (import.meta.url === `file://${process.argv[1]}`) principal();
