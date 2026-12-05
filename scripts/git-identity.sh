#!/bin/sh
# Берёт имя и email автора коммитов из .env и ставит их ТОЛЬКО для этого
# репозитория (git config --local), не трогая глобальные настройки.
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Нет .env — скопируй .env.example в .env и заполни"; exit 1; }
NAME=$(sed -n 's/^GIT_AUTHOR_NAME=//p' .env | head -1)
EMAIL=$(sed -n 's/^GIT_AUTHOR_EMAIL=//p' .env | head -1)
[ -n "$NAME" ] && [ -n "$EMAIL" ] || { echo "В .env нужны GIT_AUTHOR_NAME и GIT_AUTHOR_EMAIL"; exit 1; }
git config --local user.name "$NAME"
git config --local user.email "$EMAIL"
echo "Автор коммитов в этом репозитории: $NAME <$EMAIL>"
