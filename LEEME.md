# Página de reservas directas

Página pública para reservar los apartamentos sin pasar por Airbnb. Se publica gratis en GitHub Pages y guarda cada solicitud en el mismo Firebase de la app de balance (colección `solicitudes`).

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
| --- | --- |
| `index.html` | La página. Arriba del código está el bloque `CONFIG` con todo lo que se cambia: marca, WhatsApp, RNT, precios, amenidades y fotos. |
| `scripts/sync-ical.mjs` | Lee los calendarios de Airbnb y genera `disponibilidad.json` solo con fechas, sin datos de huéspedes. |
| `.github/workflows/publicar.yml` | Publica la página cada vez que subes un cambio y cada hora, leyendo los calendarios en el mismo paso. |

## Cómo publicarla (una sola vez)

1. **Crear el repositorio.** En GitHub, crea una organización gratis con el nombre de la marca (así el link queda como `nombre-de-la-marca.github.io`) y dentro un repositorio **público**. Si prefieres, usa la organización `controlairbnb` con un repositorio llamado `reservas`.
2. **Subir los archivos.** *Add file → Upload files*: sube `index.html` y la carpeta `scripts`.
3. **Crear la tarea automática.** *Add file → Create new file*, escribe como nombre `.github/workflows/publicar.yml`, pega el contenido de ese archivo y guarda (*Commit changes*). Se crea así porque las carpetas que empiezan con punto no siempre se dejan arrastrar.
4. **Activar Pages.** *Settings → Pages → Build and deployment → Source:* **GitHub Actions**.
5. **Conectar los calendarios de Airbnb.** En Airbnb, en el calendario de cada anuncio, busca la opción de sincronizar o conectar calendarios y copia el enlace de **Exportar calendario**. Luego en GitHub: *Settings → Secrets and variables → Actions → New repository secret*, nombre `ICAL_URLS`, y como valor los seis enlaces así:

   ```json
   {"4":"https://www.airbnb.com.co/calendar/ical/...","4B":"https://...","5":"https://...","5B":"https://...","6":"https://...","802":"https://..."}
   ```

   Va como secreto porque esos enlaces muestran tus reservas; la página publicada solo recibe las fechas.
6. **Primera publicación.** *Actions → Publicar sitio y calendarios → Run workflow*. En un par de minutos aparece el link en *Settings → Pages*.
7. **Reglas de Firebase.** Pega el archivo `firestore.rules` nuevo en *Firebase → Firestore Database → Reglas* y toca **Publicar**. Sin este paso las solicitudes no se guardan (la página igual manda al cliente a WhatsApp).

## Antes de anunciarla

En el bloque `CONFIG` de `index.html`:

- `whatsapp`: el número con indicativo, solo dígitos (ej. `573001234567`).
- `rnt`: el número del Registro Nacional de Turismo.
- `precio` de cada apartamento: hoy tiene un valor de referencia sacado del CSV de octubre con 8% menos. Pon el precio directo real.
- `amenidades` y `huespedes`: revisa cada apartamento, sobre todo el 5B y el 802, que están casi vacíos.
- `fotos`: crea una carpeta `fotos` en el repositorio, sube las imágenes (JPG, máximo unos 300 KB cada una) y pon las rutas, ej. `["fotos/6-1.jpg", "fotos/6-2.jpg", "fotos/6-3.jpg"]`. La primera es la portada.
- `horaLlegada` y `horaSalida`, si ya están definidas.

## Cómo se opera

- **Llega una solicitud:** te escribe el cliente por WhatsApp con sus fechas y un código. La solicitud también queda en Firebase (*Firestore → solicitudes*).
- **Confirmas:** revisas que las fechas sigan libres, le mandas el link de pago de Wompi o los datos para transferencia.
- **Ya pagó:** bloquea esas noches en el calendario de Airbnb. Así Airbnb no las vende y, en la siguiente hora, la página también las muestra ocupadas.
- **Saber de dónde llegan:** si compartes el link con `?origen=instagram` (o `google`, `empresa-x`, etc.), cada solicitud guarda ese origen.

## Si algo falla

- **La página no muestra disponibilidad ("Consultar"):** falta el secreto `ICAL_URLS` o un enlace está mal. Revisa la última ejecución en *Actions*; el registro dice qué apartamento no se pudo leer.
- **GitHub pausó la tarea:** si el repositorio pasa 60 días sin cambios, GitHub pausa las tareas programadas y avisa por correo. Se reactiva en *Actions* con un clic, o subiendo cualquier cambio.
- **Las solicitudes no aparecen en Firebase:** revisa que publicaste las reglas nuevas.
