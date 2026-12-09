#!/usr/bin/env bash
# Оновлює і перезбирає панель. Використання: deploy/deploy.sh [--no-pull]
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

pull=1
for arg in "$@"; do
  case "$arg" in
    --no-pull) pull=0 ;;
    *)
      echo "usage: deploy/deploy.sh [--no-pull]" >&2
      exit 2
      ;;
  esac
done

if [[ ! -f deploy/.env ]]; then
  echo "deploy: deploy/.env not found (cp deploy/.env.example deploy/.env, then fill it in)" >&2
  exit 1
fi

if [[ $pull -eq 1 ]]; then
  git pull --ff-only
fi

compose=(docker compose -f deploy/compose.yml)

if ! "${compose[@]}" up -d --build --wait --wait-timeout 180; then
  echo "deploy: failed, last logs:" >&2
  "${compose[@]}" logs --tail 100 >&2 || true
  exit 1
fi

echo "deploy: done"
