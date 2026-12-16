#!/bin/bash
# Actualiza e instala el asistente de Country Suites (desde Cloud Shell, carpeta ~/cs)
set -e
cd "$(dirname "$0")/functions"
npm install --silent --no-audit --no-fund
npm test
cd ..
firebase deploy --only functions:countrysuites --project nexora-pos-4bc3b
echo "=== LISTO: asistente actualizado ==="
