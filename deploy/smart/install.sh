#!/usr/bin/env bash
# Встановлює таймер, що щогодини знімає SMART NVMe у /var/lib/strlts-smart/nvme0.json.
# Запуск: sudo bash deploy/smart/install.sh [--rollback]
set -euo pipefail

DIR="$(dirname "$(readlink -f "$0")")"
STATE=/var/lib/strlts-smart
UNITS=(strlts-smart.service strlts-smart.timer)

usage() {
  echo "Використання: sudo bash $0 [--rollback]" >&2
}

mode=install
case "${1:-}" in
  '') ;;
  --rollback) mode=rollback ;;
  *)
    usage
    exit 2
    ;;
esac
[ "$#" -le 1 ] || {
  usage
  exit 2
}

[ "$(id -u)" -eq 0 ] || {
  echo "Запусти через sudo" >&2
  exit 1
}

if [ "$mode" = rollback ]; then
  systemctl disable --now strlts-smart.timer 2>/dev/null || true
  for u in "${UNITS[@]}"; do
    rm -f "/etc/systemd/system/$u"
  done
  rm -rf "$STATE"
  systemctl daemon-reload
  echo "Відкат виконано: таймер і $STATE прибрано, пакет smartmontools лишено."
  exit 0
fi

apt-get install -y --no-install-recommends smartmontools
# smartd вимкнено навмисно: знімок робить лише наш таймер.
# Справжній юніт на Ubuntu — smartmontools.service, а smartd.service лише його аліас.
if systemctl cat smartmontools.service >/dev/null 2>&1; then
  systemctl disable --now smartmontools.service || true
elif systemctl cat smartd.service >/dev/null 2>&1; then
  systemctl disable --now smartd.service || true
fi
systemctl is-active smartmontools.service smartd.service 2>/dev/null || true

install -d -m 0755 "$STATE"
for u in "${UNITS[@]}"; do
  install -m 0644 "$DIR/$u" "/etc/systemd/system/$u"
done
systemctl daemon-reload
systemctl enable --now strlts-smart.timer
# Для oneshot start синхронний: повертається, коли знімок готовий.
systemctl start strlts-smart.service || true

if [ -s "$STATE/nvme0.json" ]; then
  ls -l "$STATE/nvme0.json"
  head -c 300 "$STATE/nvme0.json"
  echo
else
  echo "Файл $STATE/nvme0.json не створено. Дивись: journalctl -u strlts-smart.service -n 50" >&2
  exit 1
fi
