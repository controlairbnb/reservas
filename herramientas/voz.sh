#!/usr/bin/env bash
# Voces en off de los anuncios (Google Text-to-Speech, voces Chirp 3 HD).
# Uso en Cloud Shell:  bash ~/cs/herramientas/voz.sh
set -e
P=nexora-pos-4bc3b
gcloud config set project $P >/dev/null 2>&1
gcloud services enable texttospeech.googleapis.com --project $P
mkdir -p ~/voz && cd ~/voz
T=$(gcloud auth print-access-token)
hablar() {  # archivo idioma voz velocidad texto
  python3 - "$@" <<'PY' > /tmp/req.json
import json, sys
f, idioma, voz, vel, texto = sys.argv[1:6]
print(json.dumps({"input": {"text": texto},
                  "voice": {"languageCode": idioma, "name": voz},
                  "audioConfig": {"audioEncoding": "MP3", "speakingRate": float(vel)}}))
PY
  curl -s -X POST -H "Authorization: Bearer $T" -H "x-goog-user-project: $P" \
       -H "Content-Type: application/json" -d @/tmp/req.json \
       https://texttospeech.googleapis.com/v1/text:synthesize > /tmp/res.json
  python3 - "$1" <<'PY'
import json, sys, base64
d = json.load(open("/tmp/res.json"))
if "audioContent" not in d:
    print(sys.argv[1], "ERROR:", d.get("error", {}).get("message", d)); sys.exit(0)
open(sys.argv[1] + ".mp3", "wb").write(base64.b64decode(d["audioContent"]))
print(sys.argv[1], "listo")
PY
}
hablar voz_ny_en en-US en-US-Chirp3-HD-Aoede 1.0 "New York is freezing. Barranquilla is eighty-six degrees. Rent an entire apartment in the Colombian Caribbean, with a private jacuzzi and balcony views, from about forty-six dollars a night. Book direct on WhatsApp."
hablar voz_ny_es es-US es-US-Chirp3-HD-Aoede 1.0 "En Nueva York hace frío. En Barranquilla, treinta grados. Apartamentos completos en el Caribe colombiano, con yacusi privado y balcón con vista, desde unos cuarenta y seis dólares la noche. Reserva directo por WhatsApp."
hablar voz_mad_es es-ES es-ES-Chirp3-HD-Aoede 1.0 "En Madrid hace frío. En Barranquilla, treinta grados. Apartamentos completos en el Caribe colombiano, con yacusi privado y balcón con vista, desde unos cuarenta y tres euros la noche. Reserva directo por WhatsApp."
ls -la ~/voz/*.mp3
# Deja los audios disponibles en la vista previa web (puerto 8080) para pasarlos al editor de video.
pkill -f "http.server 8080" 2>/dev/null || true
nohup python3 -m http.server 8080 --directory ~/voz > /tmp/voz-web.log 2>&1 &
sleep 1; cloudshell get-web-preview-url -p 8080 2>/dev/null || true
