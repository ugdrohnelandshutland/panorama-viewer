#!/bin/bash
# Schnürt ein Zip mit genau den Dateien, die zum Betrieb nötig sind:
# index.html, css/, js/, icons/ und LICENSE – ohne README, Changelog, Skripte und Git-Daten.
# Die Versionsnummer kommt aus js/version.js.
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(sed -n "s/.*VERSION = '\([^']*\)'.*/\1/p" js/version.js)
if [ -z "$VERSION" ]; then
  echo "Version konnte aus js/version.js nicht gelesen werden." >&2
  exit 1
fi

OUT="panorama-viewer-$VERSION.zip"
rm -f "$OUT"
zip -r -q -X "$OUT" index.html css js icons LICENSE -x '.*' '*/.*'

echo "$OUT"
unzip -l "$OUT"
