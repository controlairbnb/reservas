// Pruebas de la conversación sin Firebase ni WhatsApp: node test.mjs
import assert from 'node:assert/strict';
import { atender, leerFechas, leerHuespedes, intencion, usarIA, promptIA, limpiarIA, CONOCIMIENTO, detectarIdioma, monedaCliente, conEquivalente } from './bot.js';

const HOY = '2026-12-15';
const MS = Date.parse('2026-12-15T15:00:00Z');        // 10:00 a. m. en Bogotá
const NOCHE = Date.parse('2026-12-16T03:30:00Z');     // 10:30 p. m. en Bogotá

// Fechas
assert.deepEqual(leerFechas('20 al 23 de diciembre', HOY), { llegada: '2026-12-20', salida: '2026-12-23' });
assert.deepEqual(leerFechas('del 28 de diciembre al 2 de enero', HOY), { llegada: '2026-12-28', salida: '2027-01-02' });
assert.deepEqual(leerFechas('30 al 3 de enero', HOY), { llegada: '2026-12-30', salida: '2027-01-03' });
assert.deepEqual(leerFechas('15/01 al 18/01', HOY), { llegada: '2027-01-15', salida: '2027-01-18' });
assert.deepEqual(leerFechas('llego mañana, 3 noches', HOY), { llegada: '2026-12-16', salida: '2026-12-19' });
assert.deepEqual(leerFechas('el 5 de enero por una semana', HOY), { llegada: '2027-01-05', salida: '2027-01-12' });
assert.deepEqual(leerFechas('quiero llegar el 20 de diciembre', HOY), { llegada: '2026-12-20' });
assert.equal(leerFechas('hola buenas', HOY), null);
assert.equal(leerHuespedes('somos 4'), 4);
assert.equal(leerHuespedes('dos personas'), 2);
assert.equal(leerHuespedes('en pareja'), 2);
assert.equal(intencion('cuanto vale la noche'), 'pre');
assert.equal(intencion('es para una empresa'), 'emp');
assert.equal(intencion('me voy a hacer una lipo'), 'rec');
assert.equal(intencion('quiero hablar con un asesor'), 'hum');

const tel = '573001112233';
let ses = null;
const paso = (e, ms = MS, disp = null) => { const r = atender({ entrada: { tel, ...e }, sesion: ses, ahoraMs: ms, disp }); ses = r.sesion; return r; };
const textoDe = r => r.respuestas.map(m => m.texto).join('\n---\n');

// 1. Saludo: menú
let r = paso({ texto: 'Hola', perfil: 'Laura Gómez' });
assert.equal(r.respuestas[0].tipo, 'lista');
assert.match(r.respuestas[0].texto, /Hola Laura/);
assert.match(r.respuestas[0].texto, /10% menos/);

// 2. Reservar con fechas y huéspedes
r = paso({ opcion: 'res' });
assert.match(textoDe(r), /qué fechas/i);
r = paso({ texto: '20 al 23 de diciembre' });
assert.match(textoDe(r), /3 noches/);
r = paso({ opcion: 'h4' });
assert.equal(r.respuestas[0].tipo, 'lista');
const filas = r.respuestas[0].secciones[0].filas;
assert.ok(filas.every(f => f.titulo.length <= 24 && f.desc.length <= 72), 'límites de WhatsApp');
assert.ok(!filas.some(f => f.id === 'apto:5B'), 'el 5B recibe 3, no 4');
assert.equal(filas[0].titulo, 'Apto 4 · $846.000');
r = paso({ opcion: 'apto:6' });
assert.match(textoDe(r), /Apartamento 6/);
assert.match(textoDe(r), /\$861\.000/);
r = paso({ texto: 'laura' });
assert.match(textoDe(r), /nombre y apellido/);
r = paso({ texto: 'laura gómez' });
r = paso({ opcion: 'm2' });
assert.ok(r.solicitud);
assert.deepEqual({ ...r.solicitud }, { apto: '6', llegada: '2026-12-20', salida: '2026-12-23', noches: 3, huespedes: 4, nombre: 'Laura Gómez', telefono: '+573001112233', motivo: 'Turismo o visita familiar', precioNoche: 287000, totalEstimado: 861000, fuente: 'whatsapp', estado: 'nueva' });
assert.match(textoDe(r), /datos para la transferencia/);

// 3. Después de la solicitud se calla (lo atiende una persona) salvo "menú"
r = paso({ texto: 'gracias!' });
assert.equal(r.respuestas.length, 0);
r = paso({ texto: 'menu' });
assert.equal(r.respuestas[0].tipo, 'lista');

// 4. Eco: la empresa escribe desde el celular y el asistente se calla
ses = null;
paso({ texto: 'hola' });
r = paso({ eco: true, texto: 'Hola, ya te ayudo' });
r = paso({ texto: 'cuánto vale?' });
assert.equal(r.respuestas.length, 0);
r = paso({ texto: 'cuánto vale?' }, MS + 13 * 3600000);   // pasó la pausa
assert.match(textoDe(r), /Precios por noche/);

// 5. Disponibilidad: ocupado se excluye
ses = null;
paso({ texto: 'hola' });
paso({ texto: 'quiero reservar del 20 al 22 de diciembre' });
r = paso({ texto: 'somos 2' }, MS, { '4': [['2026-12-19', '2026-12-21']], '5B': [], '5': [], '6': [], '4B': [], '802': [] });
const ids = r.respuestas[0].secciones[0].filas.map(f => f.id);
assert.ok(!ids.includes('apto:4') && ids.includes('apto:5B'));

// 6. Fuera de horario: aviso en el saludo y al pedir persona
ses = null;
r = paso({ texto: 'buenas noches' }, NOCHE);
assert.match(r.respuestas[0].texto, /fuera de horario/);
r = paso({ opcion: 'hum' }, NOCHE);
assert.match(textoDe(r), /primera hora/);
assert.equal(r.lead.tipo, 'asesor');

// 7. Recuperación: lleva directo al 802
ses = null;
paso({ texto: 'hola, me voy a operar y busco donde recuperarme' });
r = paso({ opcion: 'rec_res' });
r = paso({ texto: '10 de enero, 2 semanas' });
r = paso({ opcion: 'h2' });
const f7 = r.respuestas[0].secciones[0].filas.filter(x => x.id.startsWith('apto:'));
assert.equal(r.respuestas[0].secciones[0].filas.at(-1).id, 'hum');
assert.equal(f7.length, 1); assert.equal(f7[0].id, 'apto:802');
paso({ opcion: 'apto:802' });
r = paso({ texto: 'Marta Ruiz' });
assert.ok(r.solicitud); assert.equal(r.solicitud.motivo, 'Tratamiento médico'); assert.equal(r.solicitud.noches, 14);

// 8. Empresas: pasa a persona con lead
ses = null;
paso({ texto: 'hola' });
paso({ opcion: 'emp' });
r = paso({ texto: 'Constructora X de Bogotá, venimos cada mes' });
assert.equal(r.lead.tipo, 'empresa');

// 9. Fechas en un solo mensaje desde el saludo
ses = null;
r = paso({ texto: 'Buenas, tienen disponible del 2 al 5 de enero para 3 personas?' });
assert.equal(r.respuestas[0].tipo, 'lista');
assert.match(r.respuestas[0].texto, /3 personas/);

// 10. Cliente con nombre de usuario de WhatsApp (sin número): primer mensaje genérico -> bienvenida
const uid = 'CO.2795268307571100';
ses = null;
const pasoU = (e, ms = MS) => { const r = atender({ entrada: { tel: '', uid, usuario: 'Acz111', ...e }, sesion: ses, ahoraMs: ms, disp: null }); ses = r.sesion; return r; };
r = pasoU({ texto: 'Hola, quiero información sobre los apartamentos de Country Suites.', perfil: '' });
assert.equal(r.respuestas[0].tipo, 'lista');
assert.match(r.respuestas[0].texto, /asistente virtual/);
pasoU({ opcion: 'res' });
pasoU({ texto: '24 al 28 de diciembre' });
pasoU({ opcion: 'h2' });
pasoU({ opcion: 'apto:4' });
pasoU({ texto: 'Ana Pérez' });
r = pasoU({ opcion: 'm1' });
assert.equal(r.respuestas[0].tipo, 'pedirTelefono');
assert.ok(!r.solicitud);
r = pasoU({ texto: 'mañana te lo paso' });
assert.match(textoDe(r), /No vi un número/);
r = pasoU({ contacto: '+57 300 555 1234', texto: '' });
assert.ok(r.solicitud);
assert.equal(r.solicitud.telefono, '+573005551234');
assert.equal(r.solicitud.noches, 4);

// 11. Sin número y no lo comparte: se guarda igual, con nota del usuario
ses = null;
pasoU({ texto: 'hola' });
pasoU({ texto: 'del 2 al 4 de enero para 2 personas' });
pasoU({ opcion: 'apto:5B' });
pasoU({ texto: 'Luis Gómez' });
pasoU({ opcion: 'm2' });
r = pasoU({ texto: 'no' });
assert.ok(r.solicitud);
assert.equal(r.solicitud.telefono, 'Usuario WhatsApp');
assert.match(r.solicitud.mensaje, /@Acz111/);
assert.equal(ses.paso, 'persona');

console.log('Todas las pruebas pasaron ✔');

// Hablar con una persona: visible y en cualquier paso
{
  ses = null;
  let r = paso({ texto: 'Hola', perfil: 'Ana Ruiz' });
  const filas = r.respuestas[0].secciones[0].filas.map(f => f.id);
  assert.equal(filas[1], 'hum');
  assert.match(r.respuestas[0].texto, /escribe \*asesor\*/);
  r = paso({ opcion: 'res' });
  assert.match(textoDe(r), /escribe \*asesor\*/);
  r = paso({ texto: 'quiero hablar con un asesor' });
  assert.match(textoDe(r), /alguien del equipo|fuera de horario/);
  assert.ok(r.lead);
  ses = null;
  paso({ texto: 'Hola' }); paso({ opcion: 'res' }); paso({ texto: '20 al 23 de diciembre' });
  r = paso({ texto: 'para una persona' });
  assert.ok(!r.lead, 'una persona como huésped no pide asesor');
  assert.notEqual(intencion('somos 3 personas'), 'hum');
  console.log('persona: ok');
}

// Inteligencia artificial: cuándo se consulta y cómo se usa lo que devuelve
{
  assert.equal(usarIA({ texto: 'hola' }, null, MS), false, 'un saludo no gasta IA');
  assert.equal(usarIA({ texto: '¿aceptan mascotas?' }, null, MS), 'primero');
  assert.equal(usarIA({ opcion: 'res' }, null, MS), false);
  assert.equal(usarIA({ texto: 'el finde' }, { paso: 'fechas' }, MS), 'si_falla');
  assert.equal(usarIA({ texto: 'Ana Pérez' }, { paso: 'nombre' }, MS), false);
  assert.equal(usarIA({ texto: 'hola?' }, { paso: 'persona', pausaHasta: MS + 1000 }, MS), false, 'callado mientras atiende una persona');
  assert.match(CONOCIMIENTO, /mascotas/); assert.match(CONOCIMIENTO, /\$161\.000/);
  const pr = promptIA({ texto: 'tienen parqueadero?', sesion: { paso: 'menu', hist: [{ r: 'c', t: 'hola' }, { r: 'a', t: '¡Hola!' }] }, ahoraMs: MS });
  assert.match(pr.sistema, /Hoy es 2026-12-15/); assert.match(pr.mensaje, /Cliente: hola/); assert.match(pr.mensaje, /tienen parqueadero/);
  // limpieza: fechas inválidas o pasadas se descartan, apto se normaliza
  assert.deepEqual(limpiarIA({ accion: 'reservar', respuesta: '', llegada: '2026-12-10', salida: '2026-12-12', huespedes: 40, apto: 'apto 4b' }, HOY), { accion: 'reservar', respuesta: '', apto: '4B' });
  assert.equal(limpiarIA({ accion: 'inventada', respuesta: 'x' }, HOY).accion, 'responder');

  const pasoIA = (texto, ia, ms = MS, disp = null) => { const r = atender({ entrada: { tel, texto, ia }, sesion: ses, ahoraMs: ms, disp }); ses = r.sesion; return r; };
  // pregunta libre en el primer mensaje: responde la IA y muestra el menú
  ses = null;
  let r = pasoIA('¿aceptan mascotas?', { accion: 'responder', respuesta: 'Sí, se admiten mascotas 🐶 ¿Para qué fechas sería?' });
  assert.match(r.respuestas[0].texto, /^¡Hola! 👋 Sí, se admiten mascotas/);
  assert.equal(r.respuestas[1].tipo, 'lista'); assert.equal(ses.paso, 'menu');
  // reservar con fechas en lenguaje libre que el lector fijo no entiende
  r = pasoIA('quiero el 6 desde el próximo viernes hasta el domingo, somos 5', { accion: 'reservar', respuesta: '', llegada: '2026-12-18', salida: '2026-12-20', huespedes: 5, apto: '6' });
  assert.equal(r.respuestas[0].tipo, 'lista');
  assert.deepEqual(r.respuestas[0].secciones[0].filas.filter(f => f.id.startsWith('apto:')).map(f => f.id), ['apto:6']);
  // en la lista, elige escribiendo
  r = pasoIA('me quedo con ese', { accion: 'reservar', respuesta: '', apto: '6' });
  assert.match(textoDe(r), /Buena elección/); assert.equal(ses.paso, 'nombre');
  // pasos de fechas: el lector fijo falla y la IA rescata
  ses = null; paso({ texto: 'hola' }); paso({ opcion: 'res' });
  r = paso({ texto: 'el puente de reyes' });
  assert.ok(r.dudoso, 'marca que no entendió');
  r = pasoIA('el puente de reyes', { accion: 'reservar', respuesta: '', llegada: '2027-01-08', salida: '2027-01-11' });
  assert.match(textoDe(r), /3 noches/); assert.equal(ses.paso, 'huespedes');
  // pregunta en medio de un paso: contesta y vuelve a preguntar
  r = pasoIA('¿hay parqueadero?', { accion: 'responder', respuesta: 'En el Caridi hay parqueadero techado según disponibilidad.' });
  assert.match(textoDe(r), /parqueadero techado/); assert.match(textoDe(r), /cuántas personas/); assert.equal(ses.paso, 'huespedes');
  // la IA pide persona
  ses = null;
  r = pasoIA('me cobraron doble la reserva de la semana pasada', { accion: 'persona', respuesta: 'Qué pena contigo, ya lo revisa alguien del equipo.' });
  assert.ok(r.lead); assert.equal(ses.paso, 'persona');
  // precios por la IA usa el texto fijo de precios
  ses = null;
  r = pasoIA('cuánto me sale más o menos', { accion: 'precios', respuesta: '' });
  assert.match(textoDe(r), /Precios por noche/);
  // sin IA (falló o tardó): se comporta como antes
  ses = null;
  r = atender({ entrada: { tel, texto: 'Hola, quiero información sobre los apartamentos de Country Suites.' }, sesion: null, ahoraMs: MS });
  assert.match(r.respuestas[0].texto, /asistente virtual/);
  console.log('IA: ok');
}

/* ---------- idioma y moneda ---------- */
{
  assert.equal(detectarIdioma('Hi! How much for 4 people in February?'), 'en');
  assert.equal(detectarIdioma('Do you have availability for Carnival?'), 'en');
  assert.equal(detectarIdioma('Hola, cuánto cuesta?'), 'es');
  assert.equal(detectarIdioma('Hi, quiero reservar'), 'es');
  assert.equal(detectarIdioma('ok', 'en'), 'en');                 // si no se sabe, sigue el de antes
  assert.equal(detectarIdioma('8', 'en'), 'en');
  assert.equal(monedaCliente('34612345678'), 'EUR');
  assert.equal(monedaCliente('13475551234'), 'USD');
  assert.equal(monedaCliente('573001234567', 'en'), 'USD');
  assert.equal(monedaCliente('573001234567'), '');
  assert.equal(conEquivalente('*$287.000*', 'USD'), '*$287.000 COP (≈ US$83)*');
  assert.equal(conEquivalente('$287.000', 'EUR'), '$287.000 COP (≈ 77 €)');
  assert.equal(conEquivalente('$287.000', ''), '$287.000');
  assert.match(promptIA({ texto: 'hi', sesion: null, idioma: 'en' }).sistema, /escribe en inglés/);
  assert.doesNotMatch(promptIA({ texto: 'hola', sesion: null }).sistema, /escribe en inglés/);
  console.log('idioma: ok');
}
