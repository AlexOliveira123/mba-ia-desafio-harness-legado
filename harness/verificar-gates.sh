#!/usr/bin/env bash
# Prova que os gates barram o que devem. Roda, com o verificador do kit-gates/:
#   1) as violações oficiais do kit-gates/ (G1-G10);
#   2) as violações do harness (harness/violacoes): variantes de G1-G10 escritas de outro jeito
#      e os exemplos das regras próprias R1 e R2. Aqui o campo `cita` traz o CAMINHO COMPLETO,
#      então uma linha com o arquivo errado (ex.: api/api/src/...) não passa.
# Uso: bash harness/verificar-gates.sh [kit|harness] [REGRA]   (precisa de git status limpo)
set -u
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
QUAL=${1:-todos}
REGRA=${2:-}
GATES="node scripts/gates.mjs"
rc=0
if [ "$QUAL" = todos ] || [ "$QUAL" = kit ]; then
  bash "$RAIZ/kit-gates/verificar.sh" "$RAIZ" "$GATES" $REGRA || rc=1
fi
if [ "$QUAL" = todos ] || [ "$QUAL" = harness ]; then
  TMP=$(mktemp -d "${TMPDIR:-/tmp}/balcao-harness.XXXXXX")
  cp "$RAIZ/kit-gates/verificar.sh" "$TMP/verificar.sh"
  cp -R "$RAIZ/harness/violacoes" "$TMP/violacoes"
  bash "$TMP/verificar.sh" "$RAIZ" "$GATES" $REGRA || rc=1
  rm -rf "$TMP"
fi
exit $rc
