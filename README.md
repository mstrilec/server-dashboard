# server-dashboard

Вебпанель керування домашнім сервером strlts-server: стан заліза, Docker-контейнери, Minecraft.

Дизайн: `docs/superpowers/specs/2026-12-09-server-dashboard-design.md`.

## Локальна розробка

```sh
pnpm install
pnpm --filter server dev   # API на http://localhost:8090 (потрібен apps/server/.env)
pnpm --filter web dev      # Vite на http://localhost:5173, /api проксується на 8090
```

Сервер приймає POST і WebSocket лише з `Origin` зі списку `DASHBOARD_ORIGINS`, тому для
розробки додай у локальний `apps/server/.env` (не в git) `http://localhost:5173`, наприклад
`DASHBOARD_ORIGINS=http://localhost:5173`.

Локально диск на огляді показує «—»: панель рахує його через `HOST_ROOT/etc/os-release`
(`/host/etc/os-release`, на сервері це змонтований файл хоста), а локально його немає.

`pnpm lint`, `pnpm exec prettier --check .`, `pnpm typecheck`, `pnpm test` — перевірки всього репо; `pnpm --filter web test` —
лише тести вебу.
