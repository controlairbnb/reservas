// Lee los calendarios iCal de Airbnb y escribe disponibilidad.json
// con las noches ocupadas de cada apartamento.
//
// Solo guarda fechas. Los calendarios de Airbnb traen datos de la reserva
// (enlace y últimos dígitos del teléfono del huésped) y nada de eso se publica.
//
// Variables de entorno:
//   ICAL_URLS  JSON con el enlace de exportación de cada apartamento, ej.
//              {"4":"https://www.airbnb.com.co/calendar/ical/123.ics?s=abc", "4B":"..."}
//   ICAL_4, ICAL_4B, ICAL_5, ICAL_5B, ICAL_6, ICAL_802  (opcional) el enlace de cada
//              apartamento en su propio secreto; tiene prioridad sobre ICAL_URLS.
//   PREV_URL   (opcional) disponibilidad.json publicada antes. Si un calendario
//              falla, se conservan sus fechas anteriores en vez de mostrarlo libre.
//
// También lee las reservas directas confirmadas (colección "ocupadas" del Firebase
// de la página, solo apartamento y fechas) para:
//   - marcarlas como ocupadas en la página y en el asistente de WhatsApp, y
//   - publicar calendario/<apto>.ics, el calendario que Airbnb importa para
//     bloquear esas noches allá (solo reservas directas, nunca las de Airbnb).

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const APTOS = ["4", "4B", "5", "5B", "6", "802"];
const FIRESTORE = "https://firestore.googleapis.com/v1/projects/controlairbnb/databases/(default)/documents/ocupadas";
const CLAVE_WEB = "AIzaSyAHs9ARJMMKEP_GlPapHQzePInvXGV3jto"; // clave web pública de la página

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

// Reservas directas confirmadas: { "4": [["2026-12-24","2026-12-28", "id"], ...] }
export async function traerDirectas(fetchFn = fetch) {
  const porApto = {};
  let token = "";
  do {
    const url = `${FIRESTORE}?pageSize=300&key=${CLAVE_WEB}` + (token ? `&pageToken=${encodeURIComponent(token)}` : "");
    const r = await fetchFn(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error("Firestore HTTP " + r.status);
    const j = await r.json();
    for (const d of j.documents || []) {
      const f = d.fields || {};
      const apto = f.apto && f.apto.stringValue, ll = f.llegada && f.llegada.stringValue, sa = f.salida && f.salida.stringValue;
      if (!APTOS.includes(apto) || !/^\d{4}-\d{2}-\d{2}$/.test(ll || "") || !/^\d{4}-\d{2}-\d{2}$/.test(sa || "") || sa <= ll) continue;
      (porApto[apto] = porApto[apto] || []).push([ll, sa, d.name.split("/").pop()]);
    }
    token = j.nextPageToken || "";
  } while (token);
  return porApto;
}

const ics = s => s.replace(/[\\;,]/g, m => "\\" + m);
export function calendarioICS(apto, reservas, ahora = new Date()) {
  const sello = ahora.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Country Suites//Reservas directas//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${ics("Country Suites - reservas directas - " + apto)}`];
  for (const [ll, sa, id] of reservas) {
    l.push("BEGIN:VEVENT", `UID:${id}-${apto}@countrysuitesbaq.com`, `DTSTAMP:${sello}`,
      `DTSTART;VALUE=DATE:${ll.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${sa.replace(/-/g, "")}`,
      "SUMMARY:Reserva directa Country Suites", "TRANSP:OPAQUE", "END:VEVENT");
  }
  l.push("END:VCALENDAR");
  return l.join("\r\n") + "\r\n";
}

async function principal() {
  let urls = {};
  try { urls = JSON.parse(process.env.ICAL_URLS || "{}"); }
  catch { console.error("ICAL_URLS no es un JSON válido. Revisa el secreto en GitHub."); process.exitCode = 1; }
  // También se puede guardar un secreto por apartamento (ICAL_4, ICAL_4B, ICAL_5, ICAL_5B, ICAL_6, ICAL_802):
  // se pega el enlace tal cual lo copia Airbnb, sin armar JSON.
  for (const a of APTOS) {
    const v = (process.env["ICAL_" + a] || "").trim();
    if (v) urls[a] = v;
  }

  let previo = {}, previoDirectas = null;
  if (process.env.PREV_URL) {
    try {
      const r = await fetch(process.env.PREV_URL, { signal: AbortSignal.timeout(15000) });
      if (r.ok) { const j = await r.json(); previo = j.apartamentos || {}; previoDirectas = j.directas || null; }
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

  // Reservas directas confirmadas (si Firebase no responde, se usan las de la última publicación)
  let directas = {}, eventos = {};
  try {
    const crudas = await traerDirectas();
    for (const apto of APTOS) {
      eventos[apto] = (crudas[apto] || []).filter(x => x[1] > desde);
      directas[apto] = unir(eventos[apto].map(x => [x[0], x[1]]), desde);
    }
    console.log("Reservas directas: " + APTOS.map(a => `${a}=${directas[a].length}`).join(" "));
  } catch (e) {
    console.warn(`No se pudieron leer las reservas directas (${e.message}). Se conservan las anteriores.`);
    for (const apto of APTOS) {
      directas[apto] = unir((previoDirectas && previoDirectas[apto]) || [], desde);
      eventos[apto] = directas[apto].map(([ll, sa]) => [ll, sa, ll + sa]);
    }
  }
  await mkdir(join(dirname(SALIDA), "calendario"), { recursive: true });
  for (const apto of APTOS) await writeFile(join(dirname(SALIDA), "calendario", apto.toLowerCase() + ".ics"), calendarioICS(apto, eventos[apto]));
  // Las noches de reservas directas también quedan ocupadas en la página y el asistente,
  // pero solo en apartamentos con calendario de Airbnb (los demás siguen "por confirmar").
  for (const apto of Object.keys(apartamentos)) {
    if (directas[apto] && directas[apto].length) apartamentos[apto] = unir(apartamentos[apto].concat(directas[apto]), desde);
  }

  const datos = { actualizado: new Date().toISOString(), apartamentos, directas };
  if (conError.length) datos.sinActualizar = conError;
  await writeFile(SALIDA, JSON.stringify(datos, null, 1) + "\n");
  console.log(`Listo: ${SALIDA} con ${Object.keys(apartamentos).length} apartamentos.`);
}

if (import.meta.url === `file://${process.argv[1]}`) principal();
