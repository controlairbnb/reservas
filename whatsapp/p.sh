#!/bin/bash
# Prueba en vivo del bot en inglés (Cloud Shell): bash whatsapp/p.sh
gcloud config set project nexora-pos-4bc3b -q 2>/dev/null
cd ~/cs/whatsapp/functions || exit 1
[ -d node_modules ] || npm install --silent >/dev/null 2>&1
clear
T=$(gcloud auth print-access-token) node probar-en.mjs "$@"
