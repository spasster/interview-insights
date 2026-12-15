#!/bin/sh
# Выкладка на сервере. Ключ CI в authorized_keys привязан к этому файлу (command="…"),
# поэтому с ним нельзя ни открыть шелл, ни поменять compose: только выкатить образ.
# Аргумент — sha коммита, на stdin — временный токен GitHub для скачивания образов.
set -eu
tag=${SSH_ORIGINAL_COMMAND:-${1:-}}
case "$tag" in *[!0-9a-f]*) tag= ;; esac
[ ${#tag} -eq 40 ] || { echo "Ожидался sha коммита из 40 символов" >&2; exit 1; }
cd "$(dirname "$0")"

IFS= read -r token
trap 'sudo docker logout ghcr.io >/dev/null' EXIT
printf '%s' "$token" | sudo docker login ghcr.io -u github-actions --password-stdin >/dev/null

sudo env IMAGE_TAG="$tag" docker compose pull -q api web
sudo env IMAGE_TAG="$tag" docker compose up -d --remove-orphans
# Образы прошлых версий больше не нужны: откат — это выкладка старого sha
sudo docker image prune -af >/dev/null
echo "Выложен $tag"
