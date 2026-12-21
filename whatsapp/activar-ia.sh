#!/bin/bash
# Activa Gemini (Vertex AI) para el asistente de Country Suites y lo despliega. Se corre desde Cloud Shell:
#   cd ~/cs && git pull -q && bash whatsapp/activar-ia.sh
set -e
P=nexora-pos-4bc3b
cd "$(dirname "$0")"
echo "1) Activando Vertex AI en $P..."
gcloud services enable aiplatform.googleapis.com --project "$P"
T=$(gcloud auth print-access-token)
MODELO=""
for m in gemini-2.5-flash gemini-2.5-flash-lite gemini-3-flash-preview; do
  R=$(curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
    "https://aiplatform.googleapis.com/v1/projects/$P/locations/global/publishers/google/models/$m:generateContent" \
    -d '{"contents":[{"role":"user","parts":[{"text":"Responde solo: hola"}]}]}')
  if echo "$R" | grep -q '"text"'; then echo "   responde: $m"; [ -z "$MODELO" ] && MODELO=$m
  else echo "   no responde: $m $(echo "$R" | grep -o '"message": *"[^"]*"' | head -1)"; fi
done
[ -z "$MODELO" ] && { echo "Ningún modelo respondió: no se despliega."; exit 1; }
echo "2) Modelo elegido: $MODELO"
SA=$(gcloud functions describe countrysuiteswa --region us-central1 --project "$P" --format='value(serviceConfig.serviceAccountEmail)')
ROLES=$(gcloud projects get-iam-policy "$P" --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)')
echo "3) Cuenta de la función: $SA"
if echo "$ROLES" | grep -qE 'roles/(editor|owner|aiplatform.user)'; then echo "   ya puede usar Vertex AI"
else gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role=roles/aiplatform.user --condition=None -q >/dev/null && echo "   permiso aiplatform.user agregado"; fi
echo "CS_MODELO=$MODELO" > functions/.env
echo "4) Desplegando..."
bash desplegar.sh
