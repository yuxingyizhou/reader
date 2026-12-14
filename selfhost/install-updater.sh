#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ $EUID == 0 && $# == 1 && ( $1 == main || $1 == stable ) ]] || { echo 'sudo bash selfhost/install-updater.sh main|stable'; exit 1; }
docker compose version
python3 --version
root=/opt/reader
if [[ -e $root/compose.yaml || -e $root/updates.json ]]; then
  echo 'Existing installation detected. Refusing to overwrite.'
  exit 1
fi
if [[ ! -s .env ]]; then echo 'Create selfhost/.env first.'; exit 1; fi
getent group reader-control >/dev/null || groupadd --system reader-control
install -d -m 700 "$root"
install -d -m 750 -g reader-control "$root/run"
install -m 600 compose.yaml updater.py .env "$root/"
install -m 644 reader-updater.service /etc/systemd/system/
cd "$root"
grep -q '^COMPOSE_PROJECT_NAME=' .env || printf '\nCOMPOSE_PROJECT_NAME=reader\n' >> .env
if [[ -n $(docker compose ps -aq) || -n $(docker volume ls -q --filter label=com.docker.compose.project="$(docker compose config --format json | python3 -c 'import json,sys;print(json.load(sys.stdin)["name"])')") ]]; then
  echo 'Existing Compose data detected. Review the project name before continuing.'
  exit 1
fi
python3 updater.py init "$1"
systemctl daemon-reload
systemctl enable --now reader-updater
