# Country Suites · asistente de WhatsApp (300 820 8980)

Responde solo en el WhatsApp de Country Suites, conectado por YCloud en coexistencia:
la app WhatsApp Business del celular sigue funcionando igual.

- `functions/bot.js`: la conversación (menú, precios, fechas libres, empresas, recuperación, solicitud de reserva).
- `functions/index.js`: recibe los avisos de YCloud, responde y guarda.
- `functions/test.mjs`: pruebas de la conversación (`npm test`), sin internet.

Cómo trabaja:
- Lee las fechas ocupadas de `countrysuitesbaq.com/disponibilidad.json` (la misma de la página).
- Cada solicitud completa se guarda en la colección `solicitudes` del Firebase de la página
  (proyecto controlairbnb), igual que las que llegan desde la web, con `fuente: "whatsapp"`.
- Cuando alguien contesta desde el celular, el asistente se calla 12 horas con ese cliente.
  El cliente puede escribir *menú* para volver a usarlo.
- Precios y descuento: arriba de `functions/bot.js` (`APTOS` y `DESCUENTO`). Si cambian en la
  página, cambiarlos también aquí y volver a desplegar.

Instalar o actualizar (Google Cloud Shell, proyecto nexora-pos-4bc3b, plan Blaze).
Es un codebase aparte ("countrysuites"): no toca el asistente de Imperial.

    git clone https://github.com/controlairbnb/reservas.git && cd reservas/whatsapp
    (cd functions && npm install)
    firebase functions:secrets:set CS_YC_API_KEY          # API key de YCloud (cuenta Country Suites)
    firebase functions:secrets:set CS_YC_WEBHOOK_SECRET   # secreto del webhook de YCloud
    firebase deploy --only functions:countrysuites --project nexora-pos-4bc3b

Webhook en YCloud: `https://us-central1-nexora-pos-4bc3b.cloudfunctions.net/countrysuiteswa`
con los eventos `whatsapp.inbound_message.received` y `whatsapp.smb.message.echoes`.
