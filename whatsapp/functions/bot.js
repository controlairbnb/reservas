/* =====================================================================
   Country Suites · asistente de WhatsApp (la conversación)
   Lógica pura: recibe el mensaje, la sesión del cliente y la disponibilidad,
   y devuelve qué responder. No toca Firebase ni YCloud (eso va en index.js).
   ===================================================================== */

export const NEGOCIO = 'Country Suites';
export const WEB = 'countrysuitesbaq.com';
export const DESCUENTO = 10;                 // % menos que en Airbnb
export const ABRE = 7 * 60, CIERRA = 21 * 60; // horario de atención de personas (hora de Colombia)
export const PAUSA_H = 12;                   // horas que el asistente se calla cuando atiende una persona
const OFF_MIN = -5 * 60;                     // Colombia, UTC-5 sin horario de verano

/* Precio por noche reservando directo y lo que paga el huésped en Airbnb. Revisar una vez al mes. */
export const APTOS = [
  { id: '5B',  nombre: 'Apartaestudio 5B', hab: '1 habitación, 1 baño', huespedes: 3, precio: 161000, airbnb: 178950, edificio: 'Caridi', extra: 'apartaestudio ejecutivo' },
  { id: '4',   nombre: 'Apartamento 4',    hab: '2 habitaciones, 2 baños', huespedes: 7, precio: 282000, airbnb: 313750, edificio: 'Caridi', extra: 'lavadora y secadora' },
  { id: '5',   nombre: 'Apartamento 5',    hab: '3 habitaciones, 2 baños', huespedes: 6, precio: 286000, airbnb: 318750, edificio: 'Caridi', extra: 'amplio, cama king' },
  { id: '6',   nombre: 'Apartamento 6',    hab: '3 habitaciones, 2 baños', huespedes: 8, precio: 287000, airbnb: 319750, edificio: 'Caridi', extra: 'jacuzzi privado y balcón' },
  { id: '4B',  nombre: 'Apartamento 4B',   hab: '2 habitaciones, 2 baños', huespedes: 7, precio: 293000, airbnb: 325850, edificio: 'Caridi', extra: 'cocina equipada' },
  { id: '802', nombre: 'Apartamento 802',  hab: '2 habitaciones, 2 baños', huespedes: 4, precio: 293000, airbnb: 325850, edificio: 'Blue 75', extra: 'ascensor, ideal para recuperación' },
];

/* ---------- utilidades ---------- */
export const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO').replace(/,/g, '.');
export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
export const ahoraBog = ms => { const d = new Date(ms + OFF_MIN * 60000); return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
export const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DSEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const fechaTxt = f => { const d = new Date(f + 'T12:00:00Z'); return `${DSEM[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
export const enHorario = ms => { const { min } = ahoraBog(ms); return min >= ABRE && min < CIERRA; };
const horarioTxt = 'de 7:00 a. m. a 9:00 p. m., todos los días';

/* ---------- idioma (español / inglés) y moneda del cliente ---------- */
const EN_RX = /\b(hi|hello|good (morning|afternoon|evening)|how much|price|prices|rate|rates|available|availability|book|booking|apartment|apartments|studio|night|nights|people|guests|we are|we re|i m|i am|i would|i d|would like|looking for|do you|can i|can you|is it|is there|are there|please|thanks|thank you|carnival|check in|check out|the|and|with|for|from|what|which|where|when|how|need|want|stay)\b/g;
const ES_RX = /\b(hola|buen[oa]s?|precio|precios|cuanto|cuesta|disponible|disponibilidad|reservar|reserva|apartamento|apartamentos|apartaestudio|noche|noches|personas|huespedes|somos|quiero|quisiera|necesito|para|por favor|gracias|carnaval|llegada|salida|el|la|los|las|que|con|del|de|una|un|y|en|me|mi|tienen|hay|como|donde|cuando)\b/g;
/* 'en' si el mensaje está claramente en inglés; 'es' si está en español; si no se sabe, se queda el de antes */
export function detectarIdioma(texto, previo = '') {
  const t = norm(texto).replace(/'/g, ' ');
  if (!t) return previo || 'es';
  const en = (t.match(EN_RX) || []).length, es = (t.match(ES_RX) || []).length;
  if (en > es) return 'en';
  if (es > en) return 'es';
  return previo || 'es';
}
/* Pesos por dólar y por euro, aproximados (TRM del 21 de diciembre de 2026). Solo para mostrar equivalencias. */
export const TASAS = { USD: 3470, EUR: 3705 };
/* Moneda de referencia del cliente: España (+34) en euros; EE. UU. y Canadá (+1) o quien escribe en inglés, en dólares */
export function monedaCliente(tel, idioma = 'es') {
  const t = String(tel || '').replace(/\D/g, '');
  if (/^34\d{9}$/.test(t)) return 'EUR';
  if (/^1\d{10}$/.test(t)) return 'USD';
  return idioma === 'en' ? 'USD' : '';
}
/* "$161.000" -> "$161.000 COP (≈ US$46)" o "(≈ 43 €)" */
export function conEquivalente(texto, moneda) {
  if (!moneda || !TASAS[moneda]) return texto;
  return String(texto).replace(/\$(\d{1,3}(?:\.\d{3})+)(?![\d.])/g, (m, n) => {
    const v = Number(n.replace(/\./g, ''));
    if (v < 20000) return m;
    const x = Math.round(v / TASAS[moneda]);
    return `${m} COP (≈ ${moneda === 'USD' ? 'US$' + x : x + ' €'})`;
  });
}

/* ---------- fechas en español ---------- */
const MES_RX = '(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*';
const MES_N = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15 };

function armar(hoy, d, m, y) {
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
  let yy = y ? (y < 100 ? 2000 + y : y) : Number(hoy.slice(0, 4));
  let f = `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (Number.isNaN(Date.parse(f + 'T12:00:00Z')) || new Date(f + 'T12:00:00Z').getUTCDate() !== d) return null;
  if (!y && f < hoy) f = `${yy + 1}${f.slice(4)}`;          // sin año y ya pasó: es el año siguiente
  return f;
}

/* Devuelve { llegada, salida } o { llegada, noches } o null. */
export function leerFechas(texto, hoy) {
  const t = ' ' + norm(texto).replace(/(\d)\s*(?:º|°)/g, '$1') + ' ';
  const hallados = [];                                       // [posición, fecha]
  let m;
  // "20 al 23 de diciembre" / "del 20 al 23 de dic": el primer día toma el mes del segundo
  const rango = new RegExp(`(\\d{1,2})\\s*(?:al|a|hasta el|hasta|y el|-)\\s*(?:el\\s*)?(\\d{1,2})\\s*(?:de\\s+)?${MES_RX}(?:\\s*(?:de|del)?\\s*(\\d{4}))?`, 'g');
  while ((m = rango.exec(t))) {
    const mes = MES_N[m[3]], y = m[4] ? Number(m[4]) : 0;
    const b = armar(hoy, Number(m[2]), mes, y);
    let a = armar(hoy, Number(m[1]), mes, y);
    if (a && b && a > b) a = armar(hoy, Number(m[1]), mes === 1 ? 12 : mes - 1, mes === 1 && y ? y - 1 : y);
    if (a && b && a > b && !y) a = sumarDias(a, -365);       // diciembre a enero sin año
    if (a && b) { hallados.push([m.index, a], [m.index + 1, b]); }
  }
  if (!hallados.length) {
    const conMes = new RegExp(`(\\d{1,2})\\s*(?:de\\s+)?${MES_RX}(?:\\s*(?:de|del)?\\s*(\\d{4}))?`, 'g');
    while ((m = conMes.exec(t))) { const f = armar(hoy, Number(m[1]), MES_N[m[2]], m[3] ? Number(m[3]) : 0); if (f) hallados.push([m.index, f]); }
    const iso = /(20\d\d)-(\d{1,2})-(\d{1,2})/g;
    while ((m = iso.exec(t))) { const f = armar(hoy, Number(m[3]), Number(m[2]), Number(m[1])); if (f) hallados.push([m.index, f]); }
    const num = /(?<![\d-])(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\s*[/\-.]\s*(\d{2,4}))?(?![\d-])/g;
    while ((m = num.exec(t))) { if (t.slice(m.index - 3, m.index).match(/\d-$/)) continue; const f = armar(hoy, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 0); if (f) hallados.push([m.index, f]); }
    const rel = [[/pasado manana/g, 2], [/(?<!pasado )manana/g, 1], [/\bhoy\b|esta noche/g, 0]];
    for (const [rx, n] of rel) while ((m = rx.exec(t))) hallados.push([m.index, sumarDias(hoy, n)]);
  }
  hallados.sort((x, y) => x[0] - y[0]);
  const fechas = [...new Set(hallados.map(h => h[1]))];
  let noches = 0;
  const mn = t.match(/(\d{1,3}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince)\s*noches?/);
  if (mn) noches = /^\d+$/.test(mn[1]) ? Number(mn[1]) : NUM[mn[1]];
  else if (/una semana|1 semana/.test(t)) noches = 7;
  else if (/dos semanas|2 semanas/.test(t)) noches = 14;
  else if (/un mes|1 mes/.test(t)) noches = 30;
  if (fechas.length >= 2 && fechas[1] > fechas[0]) return { llegada: fechas[0], salida: fechas[1] };
  if (fechas.length >= 1 && noches) return { llegada: fechas[0], salida: sumarDias(fechas[0], noches) };
  if (fechas.length === 1) return { llegada: fechas[0] };
  return null;
}

/* Número de celular escrito o compartido: devuelve +57XXXXXXXXXX o '' */
export function leerTelefono(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '3') d = '57' + d;
  return d.length >= 10 && d.length <= 15 ? '+' + d : '';
}

export function leerHuespedes(texto) {
  const t = norm(texto);
  const PAL = '(\\d{1,2}|una|un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
  const val = x => /^\d+$/.test(x) ? Number(x) : NUM[x];
  let m = t.match(new RegExp(PAL + '\\s*(?:personas?|huespedes?|adultos?|pax|nos quedamos)'))
    || t.match(new RegExp('somos\\s+' + PAL)) || t.match(new RegExp('para\\s+' + PAL + '\\s*(?:$|personas?|huespedes?|adultos?)'))
    || t.match(/(\d{1,2})\s*(?:people|persons?|guests?|adults?|of us)\b/) || t.match(/\bwe(?: are| re|'re)\s+(\d{1,2})\b/) || t.match(/\bfor\s+(\d{1,2})\s*(?:$|people|persons?|guests?|adults?)/);
  if (m && val(m[1]) >= 1 && val(m[1]) <= 20) return val(m[1]);
  m = t.match(/^(\d{1,2})$/) || t.match(new RegExp('^' + PAL + '$'));
  if (m && val(m[1]) >= 1 && val(m[1]) <= 20) return val(m[1]);
  if (/sol[oa]\b|una persona|yo nada mas/.test(t)) return 1;
  if (/pareja|\bcouple\b|\btwo of us\b|my (wife|husband|partner|girlfriend|boyfriend) and i/.test(t)) return 2;
  return 0;
}

/* ---------- disponibilidad (noches ocupadas [inicio, fin) por apartamento) ---------- */
export function estado(disp, apto, llegada, salida) {
  const r = disp && disp[apto];
  if (!r) return 'consultar';
  for (const [a, b] of r) if (a < salida && llegada < b) return 'ocupado';
  return 'libre';
}

/* ---------- mensajes ---------- */
const menu = (texto) => ({
  tipo: 'lista', texto, boton: 'Ver opciones',
  secciones: [{ titulo: NEGOCIO, filas: [
    { id: 'res', titulo: 'Reservar fechas', desc: 'Mira qué está libre y cuánto sale' },
    { id: 'hum', titulo: 'Hablar con una persona', desc: `Te atiende alguien del equipo (${horarioTxt})`.slice(0, 72) },
    { id: 'pre', titulo: 'Precios', desc: `${DESCUENTO}% menos que en Airbnb` },
    { id: 'emp', titulo: 'Empresas y convenios', desc: 'Pagan solo las noches que usan, con factura' },
    { id: 'rec', titulo: 'Recuperación de cirugía', desc: 'Apartamento 802 con ascensor' },
    { id: 'ubi', titulo: 'Ubicación y llegada', desc: 'Norte de Barranquilla' },
  ] }],
});
const txt = texto => ({ tipo: 'texto', texto });
const botones = (texto, bs) => ({ tipo: 'botones', texto, botones: bs.map(([id, titulo]) => ({ id, titulo })) });

const PRECIOS = () => `💰 *Precios por noche reservando directo* (${DESCUENTO}% menos que en Airbnb):\n\n`
  + APTOS.map(a => `• *${a.nombre}* (${a.hab}, hasta ${a.huespedes}): *${money(a.precio)}* — en Airbnb ${money(a.airbnb)}`).join('\n')
  + `\n\nFotos y detalles: ${WEB}`;

const EMPRESAS = '🏢 *Convenio para empresas*\nTu equipo llega a cualquier apartamento libre del edificio Caridi y la empresa paga *solo las noches que usa*, más IVA, con *factura a nombre de la empresa*. Un solo contacto para reservar, incluso de un día para otro.\n\nCuéntanos en un solo mensaje: *nombre de la empresa*, *ciudad desde donde viajan* y *cada cuánto vienen* a Barranquilla, y una persona te arma el convenio.';
const RECUP = '🩺 *Recuperación después de una cirugía*\nTenemos el *Apartamento 802* del edificio Blue 75:\n• Edificio con *ascensor*\n• Habitación aparte para tu *acompañante*\n• Cama king y aire acondicionado en sala y habitaciones\n• Cocina para preparar la dieta que te indique tu médico\n\n' + `Precio directo: *${money(293000)}* la noche (en Airbnb ${money(325850)}). Para estadías largas te cotizamos por semanas, con fechas flexibles por si tu salida se mueve.`;
const UBI = '📍 Estamos en el *norte de Barranquilla*: los apartamentos 4, 4B, 5, 5B y 6 en el edificio Caridi, y el 802 en el edificio Blue 75.\n\nLa dirección exacta y las indicaciones de ingreso te las enviamos cuando la reserva queda confirmada.';

/* ---------- interpretar texto libre ---------- */
export function intencion(texto) {
  const t = norm(texto);
  if (!t) return '';
  if (/^(menu|inicio|opciones|volver|0)$/.test(t)) return 'menu';
  if (/asesor|\bpersona\b|humano|alguien|hablar con|llamar|llamada|agente|operador/.test(t)) return 'hum';
  if (/empresa|convenio|corporativ|factura|nit\b|equipo de trabajo|trabajadores|colaboradores/.test(t)) return 'emp';
  if (/cirug|recuper|clinica|postoperator|operaci|procedimiento|\b802\b|ascensor|lipo|mamoplast|abdominoplast/.test(t)) return 'rec';
  if (/precio|cuanto|valor|tarifa|cuesta|cobran|costo/.test(t)) return 'pre';
  if (/donde|ubicad|direccion|ubicacion|barrio|sector|como llego|llegar/.test(t)) return 'ubi';
  if (/reserv|disponib|libre|fecha|\d+\s*noches?|hospedar|quedar|alojamiento|apartamento|apto|estadia/.test(t)) return 'res';
  return '';
}
const PIDE_PERSONA = /\b(asesor|asesora|humano|agente|operador|operadora|agent|human|representative)\b|hablar con|persona real|^persona$|^una persona$|comunicar(me)? con|me (llaman|pueden llamar)|talk to (a |an |someone|somebody|a person)|speak (to|with) (a |someone|somebody)|^(a )?person$|call me/;
const SALUDO = /^(hola|buen[oa]s?|buenas (tardes|noches|dias)|saludos|hey|hi|hello|info|informacion|que tal)\b/;


/* =====================================================================
   Inteligencia artificial (Gemini): entiende el texto libre y responde preguntas.
   El flujo de reserva sigue siendo el de siempre; la IA solo interpreta y contesta.
   ===================================================================== */
const DETALLE = {
  '4':   'Edificio Caridi. 72 m², para estrenar. 2 habitaciones y 2 baños, hasta 7 personas. Camas: habitación 1 cama queen; habitación 2 dos camas dobles; sala con sofá cama. Aire acondicionado, wifi, TV, cocina equipada (estufa de cuatro puestos, freidora de aire, cafetera y licuadora), lavadora y secadora, zona de trabajo. Almohadas de hidrogel.',
  '4B':  'Edificio Caridi. 72 m², para estrenar. Cada una de sus 2 habitaciones tiene su propio baño; hasta 7 personas. Camas: habitación 1 cama queen; habitación 2 dos camas dobles; sala con sofá cama. Aire acondicionado con sensor de presencia, wifi, TV, cocina equipada con microondas, lavadora, zona de trabajo. Almohadas de hidrogel.',
  '5':   'Edificio Caridi. El más amplio (130 m²): 3 habitaciones y 2 baños, hasta 6 personas. Camas: cama king; cama queen; cama doble. Aire acondicionado solo en la sala, wifi, TV, cocina, lavadora, zona de trabajo y balcón. No tiene agua caliente. Cuarto piso, sin ascensor.',
  '5B':  'Edificio Caridi. Apartaestudio ejecutivo de 20 m² con entrada independiente, hasta 3 personas: habitación con cama doble y su baño, y sala con sofá cama. Cocina pequeña (nevera, microondas, sandwichera, cafetera), aire acondicionado, wifi, TV y secador de pelo. Si van a ser 3 personas, hay que avisar antes de las 4:00 p. m. del día de llegada. Cuarto piso, sin ascensor.',
  '6':   'Edificio Caridi. 3 habitaciones, 2 baños y jacuzzi privado, hasta 8 personas. Camas: habitación 1 cama queen y sofá cama; habitación 2 cama doble; habitación 3 cama doble y cama matrimonial pequeña. Aire acondicionado, wifi, cocina equipada, lavadora, zona de trabajo y balcón. Cuarto piso, sin ascensor.',
  '802': 'Edificio Blue 75. Piso alto con ascensor y balcón con vista a la ciudad. 2 habitaciones y 2 baños, hasta 4 personas: habitación 1 cama king; habitación 2 una cama individual y una cama matrimonial pequeña. Aire acondicionado en sala y habitaciones, duchas con agua caliente, cocina, lavadora, wifi, TV y secador de pelo. Es el recomendado para recuperarse de una cirugía: ascensor, habitación aparte para el acompañante, cocina para la dieta y fechas flexibles. Parqueadero gratis; la llegada se coordina con el personal del edificio.',
};

export const CONOCIMIENTO = [
  `- ${NEGOCIO}: 6 apartamentos amoblados en el norte de Barranquilla (Colombia). Reservando directo (por este WhatsApp o en ${WEB}) se paga ${DESCUENTO}% menos que en Airbnb.`,
  '- Edificio Caridi (barrio Alto Prado): apartamentos 4, 4B, 5, 5B y 6. Cruzando la calle hay restaurantes y cafés; a dos o tres cuadras están los centros comerciales Villa Country, Country Plaza y Habitat, supermercados (Olímpica, Ara, D1, Carulla), droguerías y bancos. El Parque Karl C. Parrish queda a pocos pasos y la Vía 40 a unos 8 minutos en carro. Es un edificio residencial de seis apartamentos y en la entrada hay un salón de belleza. Llegada autónoma: las llaves quedan en una caja de seguridad. Parqueadero privado techado según disponibilidad (hay que avisar antes de reservar si vienen en carro).',
  '- Edificio Blue 75: apartamento 802, cerca del Parque José Martí, en el norte de Barranquilla.',
  ...APTOS.map(a => `- ${a.nombre}: ${DETALLE[a.id] || a.hab} Precio reservando directo: ${money(a.precio)} la noche (en Airbnb ${money(a.airbnb)}).`),
  '- Llegada (check-in) desde las 3:00 p. m. y salida (check-out) hasta las 12:00 m.',
  '- Se admiten mascotas.',
  '- Cómo se reserva y se paga: el cliente elige fechas y apartamento, deja su solicitud y una persona del equipo confirma que las fechas sigan libres y le envía los datos para pagar por transferencia. La reserva queda en firme cuando se recibe el pago. La dirección exacta se envía cuando la reserva está confirmada.',
  '- Empresas: convenio en los apartamentos del Caridi. La empresa paga solo las noches que usa, más IVA, con factura mensual a nombre de la empresa. Su personal llega a cualquier apartamento libre, incluso reservando de un día para otro, con una tarifa fija por noche. También estadías de un mes o más.',
  '- Estadías largas (semanas o meses) y grupos que no caben en un apartamento: los cotiza una persona del equipo.',
  `- Atención de personas del equipo: ${horarioTxt}.`,
].join('\n');

const PASO_TXT = s => ({
  nuevo: 'Es el primer mensaje del cliente.',
  menu: 'Conversación abierta: el cliente puede preguntar lo que quiera.',
  fechas: 'El asistente le acaba de pedir las fechas de llegada y salida.',
  salida: `El asistente le pidió la fecha de salida (la llegada es el ${s.llegada || '?'}).`,
  huespedes: `El asistente le preguntó cuántas personas se quedan (fechas: ${s.llegada || '?'} a ${s.salida || '?'}).`,
  apto: `El asistente le mostró los apartamentos disponibles del ${s.llegada || '?'} al ${s.salida || '?'} para ${s.huespedes || '?'} personas, para que elija uno.`,
}[s.paso] || 'Conversación abierta.');

export const ACCIONES_IA = ['responder', 'reservar', 'precios', 'empresa', 'recuperacion', 'ubicacion', 'persona', 'saludo', 'menu'];
export const ESQUEMA_IA = {
  type: 'OBJECT',
  properties: {
    accion: { type: 'STRING', enum: ACCIONES_IA },
    respuesta: { type: 'STRING' },
    llegada: { type: 'STRING' },
    salida: { type: 'STRING' },
    huespedes: { type: 'INTEGER' },
    apto: { type: 'STRING' },
  },
  required: ['accion', 'respuesta'],
};

/* ¿Consultar la IA con este mensaje? 'primero' | 'si_falla' | false */
export function usarIA(entrada, sesion, ahoraMs = Date.now()) {
  const s = sesion || { paso: 'nuevo' };
  const texto = String(entrada.texto || '').trim(), t = norm(texto);
  if (!texto || entrada.opcion || entrada.eco || entrada.contacto) return false;
  if (s.pausaHasta && ahoraMs < s.pausaHasta) return false;
  if (/^(menu|inicio)$/.test(t) || PIDE_PERSONA.test(t)) return false;
  if (SALUDO.test(t) && t.split(' ').length <= 4) return false;
  const paso = s.pausaHasta ? 'menu' : (s.paso || 'nuevo');
  if (['fechas', 'salida', 'huespedes'].includes(paso)) return 'si_falla';
  if (['nombre', 'telefono', 'motivo', 'empresa'].includes(paso)) return false;
  return 'primero';
}

/* Instrucciones y mensaje para la IA (sin llamar a nada) */
export function promptIA({ texto, sesion, ahoraMs = Date.now(), idioma = 'es' }) {
  const s = sesion || { paso: 'nuevo' };
  const hoy = ahoraBog(ahoraMs).fecha;
  const sistema = `Eres el asistente de WhatsApp de ${NEGOCIO}, apartamentos amoblados en el norte de Barranquilla. Escribes como una persona amable del equipo: cálida, cercana y breve, en español de Colombia. Tutea, salvo que el cliente escriba de usted. Máximo tres frases cortas y como mucho un emoji. No suenes a robot, no uses listas largas y no repitas el nombre del negocio en cada mensaje.

Usa SOLO la información de abajo. Si preguntan algo que no está ahí, no lo inventes: di con naturalidad que lo confirma alguien del equipo y usa la acción "persona". Nunca confirmes disponibilidad, reservas ni pagos: eso lo hace el sistema después. Nunca pidas datos de tarjetas ni claves. No des la dirección exacta.

Devuelve un JSON con:
- accion:
  "reservar": quiere ver disponibilidad, cotizar unas fechas o reservar, aunque todavía no diga fechas. En "respuesta" pon solo lo que contesta a otra pregunta que haya hecho en el mismo mensaje, o déjala vacía: no pidas fechas ni datos, el sistema lo hace.
  "responder": hace una pregunta que puedes contestar con la información (mascotas, parqueadero, camas, agua caliente, ascensor, horarios de llegada y salida, cómo se paga, qué incluye, cuál apartamento le conviene, etc.). Contesta en "respuesta" y, si viene al caso, invítalo a decirte sus fechas.
  "precios": pide los precios en general, sin fechas.
  "empresa": habla de una empresa, un convenio, factura o un equipo de trabajo que viaja.
  "recuperacion": viene a una cirugía o procedimiento y busca dónde recuperarse, sin fechas. Si da fechas, usa "reservar" con apto "802".
  "ubicacion": pregunta dónde quedan.
  "persona": pide hablar con alguien, tiene una queja, un problema con una reserva que ya tiene, quiere negociar un precio especial o pregunta algo que no está en la información.
  "saludo": solo saluda o pide información general sin nada concreto.
  "menu": pide ver las opciones.
- respuesta: el texto para el cliente (vacío si no hace falta).
- llegada y salida: fechas AAAA-MM-DD si las dio. Un rango como "del 12 al 15 de enero", "Jan 12 to 15" o "12-15 Feb" es llegada el primer día y salida el segundo. Hoy es ${hoy} (${fechaTxt(hoy)}). Si dice "mañana" o un día sin año, usa la fecha futura más cercana. Si solo dice cuántas noches, salida = llegada + noches. Si no las dio, déjalas vacías.
- huespedes: número de personas si lo dijo; si no, 0.
- apto: "4", "4B", "5", "5B", "6" o "802" si pide uno en particular; si no, vacío.

Información de ${NEGOCIO}:
${CONOCIMIENTO}

Momento de la conversación: ${PASO_TXT(s)}${idioma === 'en' ? '\n\nIMPORTANTE: el cliente escribe en inglés. Escribe "respuesta" en inglés natural y amable (los precios están en pesos colombianos, COP).' : ''}`;
  const hist = (s.hist || []).slice(-10).map(h => (h.r === 'c' ? 'Cliente: ' : 'Asistente: ') + String(h.t || '').slice(0, 400)).join('\n');
  const mensaje = (hist ? `Conversación hasta ahora:\n${hist}\n\n` : '') + `Nuevo mensaje del cliente:\n${String(texto).slice(0, 1500)}`;
  return { sistema, mensaje };
}

/* Valida lo que devolvió la IA; nunca se confía en ella sin revisar */
export function limpiarIA(ia, hoy) {
  if (!ia || typeof ia !== 'object') return null;
  const okF = f => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f + 'T12:00:00Z')) && new Date(f + 'T12:00:00Z').toISOString().slice(0, 10) === f;
  const r = { accion: ACCIONES_IA.includes(ia.accion) ? ia.accion : 'responder', respuesta: String(ia.respuesta || '').replace(/\s+\n/g, '\n').trim().slice(0, 900) };
  if (okF(ia.llegada) && ia.llegada >= hoy) r.llegada = ia.llegada;
  if (r.llegada && okF(ia.salida) && ia.salida > r.llegada && dias(r.llegada, ia.salida) <= 120) r.salida = ia.salida;
  const h = Math.round(Number(ia.huespedes) || 0); if (h >= 1 && h <= 20) r.huespedes = h;
  const a = APTOS.find(x => x.id === String(ia.apto || '').toUpperCase().replace(/^APTO\s*|^APARTAMENTO\s*/, '').trim()); if (a) r.apto = a.id;
  return r;
}

/* =====================================================================
   atender: la conversación
   entrada: { tel, texto, opcion, perfil, eco }
   sesion: lo que se guardó del cliente (o null)
   Devuelve { respuestas, sesion, solicitud?, lead? }
   ===================================================================== */
export function atender({ entrada, sesion, ahoraMs = Date.now(), disp = null }) {
  const s = sesion ? { ...sesion } : { paso: 'nuevo' };
  const hoy = ahoraBog(ahoraMs).fecha;
  const out = [];
  const fin = (extra = {}) => ({ respuestas: out, sesion: { ...s, actualizado: ahoraMs }, ...extra });

  /* La empresa contestó desde el celular: el asistente se calla con este cliente. */
  if (entrada.eco) { s.pausaHasta = ahoraMs + PAUSA_H * 3600000; s.paso = 'persona'; return fin(); }

  const texto = String(entrada.texto || '').trim();
  const op = String(entrada.opcion || '');
  const t = norm(texto);

  /* Atendiendo una persona: silencio, salvo que el cliente pida el menú. */
  if (s.pausaHasta && ahoraMs < s.pausaHasta && !/^(menu|inicio)$/.test(t) && op !== 'menu') return fin();
  if (s.pausaHasta && ahoraMs >= s.pausaHasta) { delete s.pausaHasta; s.paso = 'menu'; }
  if (/^(menu|inicio)$/.test(t)) { delete s.pausaHasta; }

  const nombreCorto = String(entrada.perfil || s.perfil || '').split(/\s+/)[0].replace(/[^\p{L}]/gu, '');
  if (entrada.perfil) s.perfil = entrada.perfil;

  const irMenu = (pre) => { s.paso = 'menu'; out.push(menu(pre || '¿Te ayudo con algo más? 👇')); return fin(); };
  const aPersona = (motivo) => {
    const dentro = enHorario(ahoraMs);
    out.push(txt(dentro
      ? '¡Claro! 🙌 Ya le aviso a alguien del equipo para que te escriba por aquí en unos minutos.'
      : `¡Claro! 🙌 Le dejo tu mensaje al equipo. Ahora mismo estamos fuera de horario (atendemos ${horarioTxt}), así que te escriben a primera hora.`));
    s.paso = 'persona'; s.pausaHasta = ahoraMs + PAUSA_H * 3600000;
    return fin({ lead: { tipo: motivo || 'asesor', tel: entrada.tel || '', usuario: entrada.usuario || '', uid: entrada.uid || '', nombre: entrada.perfil || '', texto } });
  };
  const pedirFechas = (pre) => {
    s.paso = 'fechas'; delete s.llegada; delete s.salida;
    out.push(txt((pre ? pre + '\n\n' : '') + '📅 ¿Para qué fechas sería? Escríbemelas como te quede fácil, por ejemplo:\n• _del 20 al 23 de enero_\n• _15/01 al 18/01_\n• _llego mañana, 3 noches_\n\n👤 Y si prefieres que te atienda una persona, escribe *asesor*.'));
    return fin();
  };
  const pedirHuespedes = () => {
    s.paso = 'huespedes';
    out.push(botones(`¡Perfecto! Del *${fechaTxt(s.llegada)}* al *${fechaTxt(s.salida)}* (${dias(s.llegada, s.salida)} ${dias(s.llegada, s.salida) === 1 ? 'noche' : 'noches'}).\n\n👥 ¿Cuántas personas se quedarían?`, [['h2', '1 o 2 personas'], ['h4', '3 o 4 personas'], ['h8', '5 o más']]));
    return fin();
  };
  const ofrecer = () => {
    const n = dias(s.llegada, s.salida);
    let lista = APTOS.filter(a => a.huespedes >= (s.huespedes || 1));
    if (s.soloApto) lista = lista.filter(a => a.id === s.soloApto);
    const conEstado = lista.map(a => ({ ...a, est: estado(disp, a.id, s.llegada, s.salida) }));
    const sirven = conEstado.filter(a => a.est !== 'ocupado');
    if (!lista.length) { const uno = s.soloApto && APTOS.find(a => a.id === s.soloApto); out.push(txt(uno ? `El ${uno.nombre} es para máximo ${uno.huespedes} personas. Para ${s.huespedes} te armamos una opción con otro apartamento o con dos; te paso con alguien del equipo para cotizarlo.` : `Para ${s.huespedes} personas te armamos una opción con dos apartamentos. Te paso con alguien del equipo para cotizarlo.`)); return aPersona('grupo'); }
    if (!sirven.length) {
      s.paso = 'fechas';
      out.push(botones(`😕 Qué pena, para esas fechas ya no tenemos ${s.soloApto ? 'el ' + lista[0].nombre : 'apartamentos'} libres para ${s.huespedes} ${s.huespedes === 1 ? 'persona' : 'personas'}.\n\n¿Probamos con otras fechas o prefieres que te ayude alguien del equipo?`, [['res', 'Otras fechas'], ['hum', 'Hablar con persona']]));
      return fin();
    }
    s.paso = 'apto';
    const algunoSinDato = sirven.some(a => a.est === 'consultar');
    out.push({
      tipo: 'lista',
      texto: `Mira, para *${s.huespedes} ${s.huespedes === 1 ? 'persona' : 'personas'}* del ${fechaTxt(s.llegada)} al ${fechaTxt(s.salida)} (*${n} ${n === 1 ? 'noche' : 'noches'}*) tengo estas opciones. El precio es el total de la estadía reservando directo:${algunoSinDato ? '\n\n_La disponibilidad final te la confirma una persona antes del pago._' : ''}`,
      boton: 'Ver apartamentos',
      secciones: [{ titulo: 'Total por la estadía', filas: sirven.slice(0, 9).map(a => ({
        id: 'apto:' + a.id,
        titulo: `${a.id === '5B' ? 'Estudio 5B' : 'Apto ' + a.id} · ${money(a.precio * n)}`.slice(0, 24),
        desc: `${a.hab}, hasta ${a.huespedes}. En Airbnb ${money(a.airbnb * n)}`.slice(0, 72),
      })).concat([{ id: 'hum', titulo: 'Hablar con una persona', desc: 'Te ayuda alguien del equipo' }]) }],
    });
    out.push(txt(`Fotos de cada uno: ${WEB}`));
    return fin();
  };

  /* Pedir una persona funciona en cualquier momento de la conversación */
  if (texto && PIDE_PERSONA.test(t)) return aPersona('asesor');

  /* Respuestas a botones y listas */
  if (op === 'menu') return irMenu();
  if (op === 'pre' || op === 'emp' || op === 'rec' || op === 'ubi' || op === 'hum' || op === 'res' || op === 'rec_res') {
    if (op === 'pre') { out.push(txt(PRECIOS())); out.push(botones('¿Te ayudo a mirar fechas?', [['res', 'Reservar fechas'], ['menu', 'Ver menú']])); s.paso = 'menu'; return fin(); }
    if (op === 'emp') { s.paso = 'empresa'; out.push(txt(EMPRESAS)); return fin(); }
    if (op === 'rec') { s.paso = 'menu'; out.push(botones(RECUP, [['rec_res', 'Ver mis fechas'], ['hum', 'Hablar con persona']])); return fin(); }
    if (op === 'ubi') { s.paso = 'menu'; out.push(botones(UBI, [['res', 'Reservar fechas'], ['menu', 'Ver menú']])); return fin(); }
    if (op === 'hum') return aPersona('asesor');
    if (op === 'rec_res') { s.soloApto = '802'; s.motivo = 'Tratamiento médico'; return pedirFechas(); }
    delete s.soloApto; return pedirFechas();
  }
  if (/^h[248]$/.test(op) && s.paso === 'huespedes') { s.huespedes = { h2: 2, h4: 4, h8: 5 }[op]; return ofrecer(); }
  if (op.startsWith('apto:') && s.llegada && s.salida) {
    const a = APTOS.find(x => x.id === op.slice(5));
    if (!a) return irMenu();
    s.apto = a.id; s.paso = 'nombre';
    const n = dias(s.llegada, s.salida);
    out.push(txt(`¡Buena elección! 👌 *${a.nombre}* (${a.hab}${a.extra ? ', ' + a.extra : ''}).\nDel ${fechaTxt(s.llegada)} al ${fechaTxt(s.salida)}, ${n} ${n === 1 ? 'noche' : 'noches'}: *${money(a.precio * n)}* (en Airbnb ${money(a.airbnb * n)}).\n\n✍️ ¿A nombre de quién dejamos la reserva? Escríbeme *nombre y apellido*.`));
    return fin();
  }
  if (/^m[123]$/.test(op) && s.paso === 'motivo') {
    s.motivo = { m1: 'Trabajo', m2: 'Turismo o visita familiar', m3: 'Tratamiento médico' }[op];
    return pedirTelefonoOCerrar();
  }

  /* Lo que entendió la IA (si se consultó y respondió) */
  const ia = entrada.ia ? limpiarIA(entrada.ia, hoy) : null;
  if (ia && texto && !op) {
    if (['fechas', 'salida', 'huespedes'].includes(s.paso)) {
      if (ia.accion === 'persona') return aPersona('asesor');
      if (s.paso !== 'huespedes' && ia.llegada && ia.salida) { s.llegada = ia.llegada; s.salida = ia.salida; if (ia.huespedes) s.huespedes = ia.huespedes; return s.huespedes ? ofrecer() : pedirHuespedes(); }
      if (s.paso === 'salida' && ia.salida && s.llegada && ia.salida > s.llegada) { s.salida = ia.salida; return s.huespedes ? ofrecer() : pedirHuespedes(); }
      if (s.paso === 'salida' && !ia.salida && ia.llegada && s.llegada && ia.llegada > s.llegada) { s.salida = ia.llegada; return s.huespedes ? ofrecer() : pedirHuespedes(); }
      if (s.paso === 'fechas' && ia.llegada) { s.llegada = ia.llegada; s.paso = 'salida'; out.push(txt(`Llegada el *${fechaTxt(ia.llegada)}* ✅ ¿Y la *salida*? (o cuántas noches)`)); return fin(); }
      if (s.paso === 'huespedes' && ia.huespedes) { s.huespedes = ia.huespedes; return ofrecer(); }
      if (ia.respuesta && ia.accion === 'responder') {
        out.push(txt(ia.respuesta));
        out.push(txt(s.paso === 'huespedes' ? '👥 Y para seguir: ¿cuántas personas se quedarían?' : s.paso === 'salida' ? '📅 Y para seguir: ¿qué día sales?' : '📅 Y para seguir: ¿qué fechas necesitas?'));
        return fin();
      }
    } else if (ia.accion !== 'saludo') {
      const primera = s.paso === 'nuevo';
      const hola = primera ? `¡Hola${nombreCorto ? ' ' + nombreCorto : ''}! 👋 ` : '';
      const mapa = { precios: 'pre', empresa: 'emp', recuperacion: 'rec', ubicacion: 'ubi' };
      if (ia.accion === 'menu') return irMenu('Claro, estas son las opciones 👇');
      if (ia.accion === 'persona') { if (ia.respuesta) out.push(txt(hola + ia.respuesta)); const r = aPersona('asesor'); return r; }
      if (mapa[ia.accion]) {
        if (s.paso === 'nuevo') s.paso = 'menu';
        const r = atender({ entrada: { ...entrada, texto: '', opcion: mapa[ia.accion], ia: undefined }, sesion: s, ahoraMs, disp });
        if (primera) r.respuestas.unshift(txt(`${hola}Gracias por escribirnos.`));
        return r;
      }
      if (s.paso === 'apto' && ia.apto && s.llegada && s.salida && !(ia.llegada && ia.llegada !== s.llegada)) {
        const el = APTOS.find(x => x.id === ia.apto);
        if (el && el.huespedes >= (s.huespedes || 1) && estado(disp, el.id, s.llegada, s.salida) !== 'ocupado')
          return atender({ entrada: { ...entrada, texto: '', opcion: 'apto:' + el.id, ia: undefined }, sesion: s, ahoraMs, disp });
      }
      if (ia.accion === 'reservar') {
        const f = leerFechas(texto, hoy);
        const llegada = f && f.llegada && f.salida ? f.llegada : ia.llegada, salida = f && f.llegada && f.salida ? f.salida : ia.salida;
        if (ia.apto) s.soloApto = ia.apto; else delete s.soloApto;
        const pre = (hola + (ia.respuesta || '')).trim();
        if (llegada && salida && llegada >= hoy) {
          s.llegada = llegada; s.salida = salida;
          const h = leerHuespedes(texto) || ia.huespedes;
          if (pre) out.push(txt(pre));
          if (h) { s.huespedes = h; return ofrecer(); }
          return pedirHuespedes();
        }
        if (llegada && llegada >= hoy) { s.llegada = llegada; s.paso = 'salida'; if (ia.huespedes) s.huespedes = ia.huespedes; out.push(txt(`${pre ? pre + '\n\n' : ''}Llegada el *${fechaTxt(llegada)}* ✅ ¿Y la *salida*? (o cuántas noches)`)); return fin(); }
        if (ia.huespedes) s.huespedes = ia.huespedes; else delete s.huespedes;
        return pedirFechas(pre || '¡Con gusto te ayudo a reservar!');
      }
      if (ia.respuesta) {
        out.push(txt(hola + ia.respuesta));
        if (primera) out.push(menu('Si quieres, también puedes elegir una opción 👇'));
        if (s.paso !== 'apto') s.paso = 'menu';
        return fin();
      }
    }
  }

  /* Texto libre según el paso en que va */
  if (s.paso === 'fechas' && texto) {
    const f = leerFechas(texto, hoy);
    if (f && f.llegada && f.salida) {
      if (f.llegada < hoy) return pedirFechas('Esa fecha de llegada ya pasó.');
      if (dias(f.llegada, f.salida) > 120) { out.push(txt('Para estadías de más de 4 meses te cotiza una persona del equipo.')); return aPersona('larga'); }
      s.llegada = f.llegada; s.salida = f.salida;
      if (s.huespedes) return ofrecer();
      return pedirHuespedes();
    }
    if (f && f.llegada) { s.llegada = f.llegada; s.paso = 'salida'; out.push(txt(`Llegada el *${fechaTxt(f.llegada)}* ✅ ¿Y la *salida*? (o cuántas noches)`)); return fin(); }
    const i = intencion(texto);
    if (i && i !== 'res') return atender({ entrada: { ...entrada, texto: '', opcion: i }, sesion: s, ahoraMs, disp });
    out.push(txt('Uy, no logré entender las fechas 🙈 ¿Me las escribes así? _del 20 al 23 de enero_ o _15/01 al 18/01_.'));
    return fin({ dudoso: true });
  }
  if (s.paso === 'salida' && texto) {
    const f = leerFechas(texto, hoy);
    const nm = norm(texto).match(/^(\d{1,3})$/);
    let salida = f && (f.salida || (f.llegada > s.llegada ? f.llegada : null));
    if (!salida && f && f.noches) salida = sumarDias(s.llegada, f.noches);
    if (!salida && nm) salida = sumarDias(s.llegada, Number(nm[1]));
    if (!salida) { const g = leerFechas('del ' + fechaTxt(s.llegada).split(' ').slice(1).join(' ') + ' ' + texto, hoy); if (g && g.salida) salida = g.salida; }
    if (salida && salida > s.llegada) { s.salida = salida; return s.huespedes ? ofrecer() : pedirHuespedes(); }
    out.push(txt('¿Y qué día sales? Escríbelo así: _23 de enero_, o dime cuántas noches (por ejemplo _3 noches_).'));
    return fin({ dudoso: true });
  }
  if (s.paso === 'huespedes' && texto) {
    const h = leerHuespedes(texto);
    if (h) { s.huespedes = h; return ofrecer(); }
    out.push(botones('¿Cuántas personas se quedarían?', [['h2', '1 o 2 personas'], ['h4', '3 o 4 personas'], ['h8', '5 o más']]));
    return fin({ dudoso: true });
  }
  if (s.paso === 'nombre' && texto) {
    const limpio = texto.replace(/[^\p{L}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (limpio.split(' ').length < 2 || limpio.length < 5 || limpio.length > 80) { out.push(txt('¿Me regalas *nombre y apellido*? Así dejamos la reserva a nombre de quien llega.')); return fin(); }
    s.nombre = limpio.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    if (s.motivo) return pedirTelefonoOCerrar();
    s.paso = 'motivo';
    out.push(botones(`Gracias, ${s.nombre.split(' ')[0]} 😊 ¿Y el viaje es por…?`, [['m1', 'Trabajo'], ['m2', 'Turismo o familia'], ['m3', 'Tratamiento médico']]));
    return fin();
  }
  if (s.paso === 'telefono' && s.apto) {
    const num = leerTelefono(entrada.contacto || texto);
    if (num) { s.telefono = num; return cerrarSolicitud(); }
    s.intentosTel = (s.intentosTel || 0) + 1;
    if (s.intentosTel >= 2 || /^(no|despues|luego|omitir|no tengo)\b/.test(t)) return cerrarSolicitud();
    out.push(txt('No vi un número 🙈 Escríbelo así: *300 123 4567*, o toca el botón para compartirlo.'));
    return fin();
  }
  if (s.paso === 'empresa' && texto) {
    out.push(txt('¡Mil gracias! 🙌 Con eso te armamos el convenio.'));
    return aPersona('empresa');
  }

  /* Texto suelto: intención, fechas directas o saludo */
  const soloSaludo = SALUDO.test(t) && t.split(' ').length <= 4;
  const i = soloSaludo ? '' : intencion(texto);
  if (i === 'menu') return irMenu('Este es el menú 👇');
  const f = texto ? leerFechas(texto, hoy) : null;
  if (f && f.llegada && f.salida && f.llegada >= hoy) {
    s.llegada = f.llegada; s.salida = f.salida; delete s.soloApto;
    const h = leerHuespedes(texto);
    if (h) { s.huespedes = h; return ofrecer(); }
    return pedirHuespedes();
  }
  if (i && !(s.paso === 'nuevo' && i === 'res')) return atender({ entrada: { ...entrada, texto: '', opcion: i }, sesion: s, ahoraMs, disp });

  if (s.paso === 'nuevo' || SALUDO.test(t) || !s.paso || s.paso === 'menu' || s.paso === 'persona') {
    const primera = s.paso === 'nuevo';
    s.paso = 'menu';
    const fuera = enHorario(ahoraMs) ? '' : `\n\n🌙 Ahora el equipo está fuera de horario (${horarioTxt}), pero yo te ayudo con fechas, precios y tu solicitud de reserva.`;
    out.push(menu(primera
      ? `¡Hola${nombreCorto ? ' ' + nombreCorto : ''}! 👋 Qué bueno que nos escribes. Soy el asistente virtual de *${NEGOCIO}*: tenemos 6 apartamentos amoblados en el norte de Barranquilla y, reservando directo, te salen *${DESCUENTO}% menos que en Airbnb*.${fuera}\n\nCuéntame qué necesitas con tus palabras (por ejemplo _del 20 al 23 de enero para 4 personas_) o elige una opción 👇\n\n👤 Si prefieres que te atienda una persona, elige *Hablar con una persona* o escribe *asesor*.`
      : `¡Hola${nombreCorto ? ' ' + nombreCorto : ''}! 👋 ¿En qué te ayudo? 👇${fuera}`));
    return fin();
  }
  s.paso = 'menu'; out.push(menu('Perdóname, no te entendí bien 🙈 ¿Me lo escribes de otra forma o eliges una opción? 👇')); return fin({ dudoso: true });

  function pedirTelefonoOCerrar() {
    if (entrada.tel || s.telefono) return cerrarSolicitud();
    s.paso = 'telefono'; s.intentosTel = 0;
    out.push({ tipo: 'pedirTelefono', texto: `📱 Último paso, ${s.nombre.split(' ')[0]}: compártenos tu número de WhatsApp para enviarte los datos de pago. Toca el botón de abajo o escríbelo (por ejemplo *300 123 4567*).` });
    return fin();
  }

  function cerrarSolicitud() {
    const a = APTOS.find(x => x.id === s.apto);
    const n = dias(s.llegada, s.salida);
    const tel = s.telefono || (entrada.tel ? '+' + String(entrada.tel).replace(/\D/g, '') : '');
    const solicitud = {
      apto: a.id, llegada: s.llegada, salida: s.salida, noches: n, huespedes: Math.min(12, Math.max(1, s.huespedes || 1)),
      nombre: s.nombre, telefono: tel || 'Usuario WhatsApp', motivo: (s.motivo || 'Otro').slice(0, 40),
      precioNoche: a.precio, totalEstimado: a.precio * n, fuente: 'whatsapp', estado: 'nueva',
    };
    if (!tel) solicitud.mensaje = `Escribió por WhatsApp con nombre de usuario${entrada.usuario ? ' @' + entrada.usuario : ''}, sin número. Contestar en el chat de WhatsApp.`.slice(0, 500);
    out.push(txt(`✅ *¡Listo, ${s.nombre.split(' ')[0]}! Ya quedó tu solicitud.*\n\n🏠 ${a.nombre} (${a.edificio})\n📅 ${fechaTxt(s.llegada)} → ${fechaTxt(s.salida)} (${n} ${n === 1 ? 'noche' : 'noches'})\n👥 ${solicitud.huespedes} ${solicitud.huespedes === 1 ? 'persona' : 'personas'}\n💰 Total: *${money(a.precio * n)}* (en Airbnb ${money(a.airbnb * n)})\n\n`
      + (enHorario(ahoraMs)
        ? 'Una persona del equipo revisa que las fechas sigan libres y te envía por aquí los *datos para la transferencia*. La reserva queda en firme cuando recibimos el pago.'
        : `Ahora estamos fuera de horario (${horarioTxt}). A primera hora una persona revisa las fechas y te envía los *datos para la transferencia*. La reserva queda en firme cuando recibimos el pago.`)));
    s.paso = 'persona'; s.pausaHasta = ahoraMs + PAUSA_H * 3600000;
    ['apto', 'llegada', 'salida', 'huespedes', 'soloApto', 'motivo', 'intentosTel'].forEach(k => delete s[k]);
    return fin({ solicitud });
  }
}
