#!/bin/sh
# Собирает ZIP для загрузки в Chrome Web Store: только файлы расширения,
# без тестов, демо-заглушек и документации.
set -e
cd "$(dirname "$0")/.."
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
OUT="dist/pereezd-$VERSION.zip"
mkdir -p dist
rm -f "$OUT"
zip -qr "$OUT" manifest.json background.js content.js panel.html panel.css panel.js lib ui icons
echo "Готово: $OUT"
