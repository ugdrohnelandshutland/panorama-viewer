#!/bin/bash
# Startet einen lokalen Webserver für den Panorama Viewer.
# ES-Module funktionieren nicht über file:// – deshalb ein Server.
cd "$(dirname "$0")" || exit 1
PORT="${1:-8000}"
echo "Panorama Viewer:  http://localhost:$PORT"
exec python3 -m http.server "$PORT"
