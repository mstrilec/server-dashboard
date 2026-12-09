# Панель керування strlts-server — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Власна вебпанель для strlts-server (стан заліза, схема сервісів, Docker-контейнери, Minecraft з консоллю і діями над гравцями), доступна з ПК у LAN і з телефона через Tailscale.

**Architecture:** Один Node-процес (Fastify) у контейнері з `network_mode: host` роздає зібраний React і дає REST + один WebSocket. Docker — лише через docker-socket-proxy на `127.0.0.1:2375`. Minecraft переїжджає в контейнер `itzg/minecraft-server`, команди йдуть через RCON на `127.0.0.1:25575`, консоль — потік `docker logs`.

**Tech Stack:** TypeScript, pnpm workspaces, Node 24, Fastify 5 (`@fastify/websocket`, `@fastify/secure-session`, `@fastify/rate-limit`, `@fastify/static`), `dockerode`, `systeminformation`, `rcon-client`, `better-sqlite3`, `argon2`, `zod`; React 19 + Vite, React Router, TanStack Query, Tailwind 4, shadcn/ui (перестилізований), Recharts, `@xterm/xterm`; Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-09-server-dashboard-design.md` (у Task 1 копіюється в репо `server-dashboard`). Макети: `.superpowers/brainstorm/1966-1796835415/content/overview-b-schema-v2.html`, `minecraft-tab.html` у `M:\projects\server-shell`.

**Де працюємо:** код — `M:\projects\server-dashboard` (клон `github.com/mstrilec/server-dashboard`, публічний). Зміни правил хоста — `M:\projects\server-shell\scripts\`. На сервері: `ssh -i ~/.ssh/pokedrop_server maksym@192.168.0.222`, без sudo. Кроки з позначкою **[власник, sudo]** виконує власник; Claude готує команду й перевіряє результат.

## Global Constraints

- Жодних секретів у git: лише `*.env.example`. Реальні `.env` — тільки на сервері, права `600`.
- Не чіпати: Funnel на 443 → `127.0.0.1:3000`, порти 9600 TCP/UDP і 8081 TCP (інвертор), роутер, `online-mode=false`.
- Панель не доступна з інтернету: порт `8090` відкритий у UFW лише `from 192.168.0.0/24`; телефон — `tailscale serve --bg --https=8443 http://127.0.0.1:8090` (не `funnel`).
- Docker тільки через proxy: дозволено `CONTAINERS=1`, `EVENTS=1`, `ALLOW_START=1`, `ALLOW_STOP=1`, `ALLOW_RESTARTS=1`; `POST=0`, `EXEC=0`, `IMAGES=0`, `VOLUMES=0`, `NETWORKS=0`.
- Контейнери з міткою `dashboard.protected=true` (панель і proxy) — лише `restart`, ніколи `stop`.
- Minecraft-контейнер шукається за міткою `dashboard.kind=minecraft`, не за іменем.
- Сесія: cookie `sd_session`, httpOnly, `SameSite=Strict`, `secure: 'auto'`, 30 днів. Вхід: максимум 5 спроб / хвилину / IP. `trustProxy: '127.0.0.1'` (лише `tailscale serve`).
- Усі POST і WS вимагають сесію та `Origin` зі списку `DASHBOARD_ORIGINS`.
- Нік гравця: `^[A-Za-z0-9_]{1,16}$`. Команда з консолі: ≤ 256 символів, без `\n`/`\r`, провідний `/` прибирається.
- Історія метрик: точка раз на 60 с, зберігання 24 год.
- Інтерфейс лише українською. Кольори, шрифти й принципи — спека §8 (токени дослівно). Шрифти самохостяться через `@fontsource/*`.
- Node 24 LTS (`node:24-bookworm-slim`), образи в compose зафіксовані конкретними тегами.
- Push у GitHub і PR — лише після «так» від власника.

## Review Focus

1. **Minecraft ще стартує (RCON не відповідає 1–3 хв).** Стан `starting`, команди й дії вимкнені, жодних 500 і спаму помилок у лог. Тест у Task 8.
2. **Нік з пробілом, `;` чи кирилицею, координати `NaN`/`1e9`, причина кіку з переносом рядка.** Відмова 400 з поясненням, команда не надсилається. Тест у Task 7.
3. **Контейнер Minecraft видалено (`compose down`) або старий `./run.sh` тримає порт 25588.** «Запустити» дає зрозумілу помилку (404 / 409) з текстом, що робити. Тест у Task 8.
4. **WebSocket з чужого `Origin` або без cookie.** З'єднання закривається кодом 4401/4403, жодних даних. Тест у Task 6.
5. **Датчик температури недоступний у контейнері / диск не змонтований.** `temperatureC: null` → UI показує «—», решта метрик працює. Тест у Task 4.

---

## Структура файлів

```
server-dashboard/
  package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  .prettierrc  .gitignore
  .github/workflows/ci.yml  .github/dependabot.yml
  docs/superpowers/specs/2026-12-09-server-dashboard-design.md  docs/superpowers/plans/2026-12-09-server-dashboard.md
  packages/shared/src/{index,metrics,containers,minecraft,topology,ws}.ts
  apps/server/src/
    main.ts  app.ts  config.ts
    auth/{password,session,origin}.ts
    metrics/{collector,history,sampler}.ts
    docker/{client,containers,logs}.ts
    minecraft/{parse,commands,rcon,port-check,service}.ts
    topology/topology.ts
    ws/hub.ts
    routes/{auth,metrics,containers,minecraft,topology}.ts
    cli/hash-password.ts
  apps/server/test/…            (дзеркалить src/)
  apps/web/src/
    main.tsx  App.tsx  styles/{tokens.css,index.css}
    lib/{api,ws,format}.ts
    components/ui/{button,dialog,input,segmented}.tsx
    components/{AppShell,Cells,StatusSquare,Console,ConfirmDialog}.tsx
    pages/Login.tsx
    pages/overview/{OverviewPage,Meters,TopologyGraph,TopologyTree,NodePanel,HistoryCharts}.tsx
    pages/minecraft/{MinecraftPage,McHeader,CommandInput,PlayersList,TeleportForm}.tsx
    pages/{ContainersPage,LogsPage}.tsx
  apps/web/test/…
  deploy/
    Dockerfile  compose.yml  .env.example  dashboard.config.json  deploy.sh  README.md
    minecraft/compose.yml  minecraft/.env.example
```

---

### Task 1: Каркас репозиторію

**Files:**
- Create: усі кореневі файли зі структури, `packages/shared/package.json`, `packages/shared/src/index.ts`, `packages/shared/test/smoke.test.ts`, `apps/server/package.json`, `apps/web/package.json` (порожні скрипти), копії спеки й плану в `docs/superpowers/`.

**Interfaces:**
- Produces: кореневі скрипти `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`; пакет `@sd/shared` (ESM, `exports: "./src/index.ts"` для dev, збірка `tsc` у `dist`).

- [ ] **1.1** `git clone https://github.com/mstrilec/server-dashboard M:/projects/server-dashboard`. Скопіювати спеку й план із `M:\projects\server-shell\docs\superpowers\`.
- [ ] **1.2** Корінь: `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `package.json` (`"packageManager": "pnpm@10"`, `engines.node: ">=24"`), `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `module/moduleResolution: NodeNext` для server/shared), ESLint flat config (typescript-eslint, react-hooks для web), Prettier, `.gitignore` (`node_modules`, `dist`, `.env`, `*.db`, `.superpowers/`).
- [ ] **1.3** Тест `packages/shared/test/smoke.test.ts`: `expect(SHARED_VERSION).toBe(1)`; `src/index.ts` експортує `export const SHARED_VERSION = 1`.
- [ ] **1.4** Run: `pnpm install && pnpm lint && pnpm typecheck && pnpm test`. Expected: усе зелене, 1 тест пройшов.
- [ ] **1.5** CI `.github/workflows/ci.yml`: на push і PR — `pnpm install --frozen-lockfile`, lint, typecheck, test, `docker build -f deploy/Dockerfile .` (крок збірки образу додається, але вмикається в Task 14 — до того `if: hashFiles('deploy/Dockerfile') != ''`). Dependabot: npm, docker, github-actions щотижня.
- [ ] **1.6** Коміт у `main`: `chore: scaffold monorepo`. Далі вся робота — гілка `feat/v1`.

---

### Task 2: Спільні схеми (`@sd/shared`)

**Files:**
- Create: `packages/shared/src/{metrics,containers,minecraft,topology,ws}.ts`, `packages/shared/test/schemas.test.ts`

**Interfaces:**
- Produces (zod-схема `XSchema` + `type X = z.infer<…>` для кожного):
  - `MetricsSnapshot { at: number; cpu: { percent: number; model: string; cores: number }; memory: { usedBytes: number; totalBytes: number }; disk: { usedBytes: number; totalBytes: number } | null; temperatureC: number | null; network: { rxBytesPerSec: number; txBytesPerSec: number }; uptimeSec: number; os: string }`
  - `MetricsPoint { at: number; cpu: number; memUsedBytes: number; tempC: number | null; rxBps: number; txBps: number }`
  - `ContainerState = 'running'|'exited'|'restarting'|'paused'|'created'|'dead'`; `ContainerSummary { id; name; project: string|null; service: string|null; state: ContainerState; status: string; startedAt: string|null; exitCode: number|null; memoryBytes: number|null; protected: boolean; kind: 'minecraft'|null }`; `ContainerAction = 'start'|'stop'|'restart'`
  - `McStatus = 'missing'|'stopped'|'crashed'|'starting'|'running'`; `Player { name: string; op: boolean; dimension: string|null; pos: { x: number; y: number; z: number }|null }`; `McState { status: McStatus; containerId: string|null; startedAt: string|null; players: Player[]; online: number; max: number|null; tps: number|null; memoryBytes: number|null; memoryLimitBytes: number|null }`
  - `TeleportRequest { who: string; to: { player: string } | { x: number; y: number; z: number } }`; `KickRequest { reason?: string }`; `CommandRequest { command: string }`; `CommandResult { output: string }`
  - `TopologyNode { id; label; side: 'left'|'right'; kind: 'project'|'minecraft'|'static'|'planned'; status: 'ok'|'partial'|'down'|'stopped'|'static'|'planned'; running: number; total: number; description: string|null; containerIds: string[] }`; `Topology { host: { label: string; os: string; uptimeSec: number }; nodes: TopologyNode[] }`
  - `Channel = 'metrics'|'containers'|'minecraft'|\`logs:${string}\``; `ClientMessage = { type:'subscribe'|'unsubscribe'; channel: Channel }`; `ServerMessage = { type:'metrics'; data: MetricsSnapshot } | { type:'containers'; data: ContainerSummary[] } | { type:'minecraft'; data: McState } | { type:'log'; containerId: string; lines: string[] } | { type:'error'; message: string }`
  - `ApiError { error: string; message: string }` (message — український текст для UI).

- [ ] **2.1** Тести: кожна схема парсить валідний приклад; `ClientMessageSchema` відкидає `{type:'subscribe', channel:'foo'}`; `ChannelSchema` приймає `'logs:abc123'`; `TeleportRequestSchema` приймає обидві форми `to`.
- [ ] **2.2** Run `pnpm --filter @sd/shared test` → FAIL (модулів немає).
- [ ] **2.3** Реалізувати схеми, реекспорт з `index.ts`.
- [ ] **2.4** Run → PASS. Коміт `feat(shared): message schemas`.

---

### Task 3: Сервер — конфіг, застосунок, вхід

**Files:**
- Create: `apps/server/src/{main,app,config}.ts`, `auth/{password,session,origin}.ts`, `routes/auth.ts`, `cli/hash-password.ts`, `apps/server/test/auth.test.ts`, `test/helpers.ts`

**Interfaces:**
- Produces:
  - `loadConfig(env: NodeJS.ProcessEnv): Config` — `Config { port: number (PORT, дефолт 8090); host: string ('0.0.0.0'); passwordHash: string (DASHBOARD_PASSWORD_HASH); sessionSecretHex: string (SESSION_SECRET, 64 hex); origins: string[] (DASHBOARD_ORIGINS, через кому); dockerUrl: string (DOCKER_URL, 'http://127.0.0.1:2375'); rcon: { host: string; port: number; password: string } (RCON_HOST '127.0.0.1', RCON_PORT 25575, RCON_PASSWORD); mcPort: number (MC_PORT 25588); mcDataDir: string (MC_DATA_DIR '/mc'); hostRoot: string (HOST_ROOT '/host'); dataDir: string (DATA_DIR '/data'); topologyConfigPath: string (TOPOLOGY_CONFIG '/config/dashboard.config.json'); webDist: string|null (WEB_DIST) }`. Невалідне — кидає з переліком змінних.
  - `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>` (argon2id).
  - `isAllowedOrigin(origin: string | undefined, allowed: string[]): boolean`.
  - `buildApp(deps: AppDeps): Promise<FastifyInstance>`; `AppDeps { config: Config; metrics?; docker?; minecraft?; topology? }` — сервіси з Task 4–9 передаються сюди (у тестах — фейки); `requireSession` (preHandler), доступний як `app.requireSession`.
  - Routes: `POST /api/auth/login {password}` → 204 + cookie | 401 `{error:'bad_password', message:'Неправильний пароль'}` | 429 `{error:'too_many', message:'Забагато спроб. Спробуй за хвилину'}`; `POST /api/auth/logout` → 204; `GET /api/auth/me` → 204 | 401; `GET /api/health` → 204 без сесії (для healthcheck).
  - CLI: `pnpm --filter server hash-password` питає пароль (без луни) і друкує хеш.

- [ ] **3.1** Тести (`app.inject`): правильний пароль → 204 і `set-cookie` містить `sd_session`, `HttpOnly`, `SameSite=Strict`; неправильний → 401 з `message: 'Неправильний пароль'`; 6-та спроба за хвилину → 429; `/api/auth/me` без cookie → 401, з cookie → 204; POST з `Origin: http://evil.test` → 403 `{error:'bad_origin'}`; POST без `Origin` → 403; `loadConfig({})` кидає й називає `DASHBOARD_PASSWORD_HASH`.
- [ ] **3.2** Run `pnpm --filter server test auth` → FAIL.
- [ ] **3.3** Реалізувати: `@fastify/secure-session` (`cookieName: 'sd_session'`, `key: Buffer.from(sessionSecretHex,'hex')`, cookie `{ httpOnly: true, sameSite: 'strict', secure: 'auto', path: '/', maxAge: 2592000 }`), `@fastify/rate-limit` лише на `/api/auth/login` (`max: 5, timeWindow: '1 minute'`), глобальний `onRequest` для не-GET: `isAllowedOrigin` інакше 403. Невдалий вхід логувати `warn` з IP. `trustProxy: '127.0.0.1'`. Якщо `webDist` задано — `@fastify/static` + SPA-fallback на `index.html` для не-`/api` шляхів.
- [ ] **3.4** Run → PASS. Коміт `feat(server): config and password login`.

---

### Task 4: Метрики заліза та історія

**Files:**
- Create: `apps/server/src/metrics/{collector,history,sampler}.ts`, `routes/metrics.ts`, тести `test/metrics/*.test.ts`

**Interfaces:**
- Consumes: `MetricsSnapshot`, `MetricsPoint` (Task 2); `Config.hostRoot`, `Config.dataDir`.
- Produces:
  - `collectSnapshot(src: MetricsSource): Promise<MetricsSnapshot>`; `MetricsSource` — інтерфейс-обгортка над `systeminformation` + `fs.statfs(hostRoot)` + `os.uptime()` + читанням `${hostRoot}/etc/os-release` (`PRETTY_NAME`). `createMetricsSource(hostRoot: string): MetricsSource`.
  - `class MetricsHistory { constructor(dbPath: string); record(p: MetricsPoint): void; since(ms: number): MetricsPoint[]; prune(olderThanMs: number): void; close(): void }` — таблиця `metrics(at INTEGER PRIMARY KEY, cpu REAL, mem INTEGER, temp REAL, rx REAL, tx REAL)`; `':memory:'` у тестах.
  - `class MetricsSampler extends EventEmitter { constructor(src, history, opts?: { liveMs?: 2000; pointMs?: 60000; retentionMs?: 86400000 }); start(): void; stop(): void; latest(): MetricsSnapshot | null }` — подія `'snapshot'`; кожні `pointMs` пише середнє накопичених знімків у history і робить `prune(now - retentionMs)`.
  - `GET /api/metrics/history` → `MetricsPoint[]` за 24 год (потрібна сесія).

- [ ] **4.1** Тести: `collectSnapshot` з фейковим source (cpu 7.2, mem 2.4e9/31e9, statfs total 232e9 free 161e9, temp 34.9) повертає `disk.usedBytes === 71e9`, `temperatureC === 34.9`; якщо source повертає `temp: null` і `statfs` кидає — `temperatureC === null`, `disk === null`, решта заповнена (Review Focus 5); `MetricsHistory`: record 3 точки, `since` повертає 2 нові, `prune` видаляє стару; `MetricsSampler` з фейковими таймерами (`vi.useFakeTimers`): після 60 с у history одна точка з `cpu` = середнє 30 знімків; `/api/metrics/history` без сесії → 401.
- [ ] **4.2** Run → FAIL.
- [ ] **4.3** Реалізувати. `cpu.percent` = `si.currentLoad().currentLoad`; `temperatureC` = `si.cpuTemperature().main` (NaN/null → null); мережа = сума `si.networkStats('*')` по фізичних інтерфейсах (`rx_sec`, `tx_sec`), виключити `lo`, `docker*`, `veth*`, `br-*`, `pd-*`, `mc-*`, `tailscale*`.
- [ ] **4.4** Run → PASS. Коміт `feat(server): host metrics and 24h history`.

---

### Task 5: Docker — контейнери і дії

**Files:**
- Create: `apps/server/src/docker/{client,containers}.ts`, `routes/containers.ts`, `test/docker/containers.test.ts`

**Interfaces:**
- Consumes: `ContainerSummary`, `ContainerAction` (Task 2); `Config.dockerUrl`.
- Produces:
  - `createDocker(url: string): Dockerode` (`new Docker({ host, port, protocol: 'http' })`).
  - `class ContainerService extends EventEmitter { constructor(docker: DockerLike); list(): Promise<ContainerSummary[]>; get(id: string): Promise<ContainerSummary | null>; findByKind(kind: 'minecraft'): Promise<ContainerSummary | null>; act(id: string, action: ContainerAction, opts?: { timeoutSec?: number }): Promise<void>; watch(): void; unwatch(): void }` — `DockerLike` — мінімальний інтерфейс методів dockerode, які використовуються (для фейків). `watch()` слухає `docker.getEvents({filters:{type:['container']}})` і кожні 10 с оновлює `memoryBytes` (`container.stats({stream:false})`, `memory_stats.usage - (memory_stats.stats.inactive_file ?? 0)`), емітить `'change'` з повним списком.
  - Помилки: `class ProtectedContainerError`, `class ContainerNotFoundError`.
  - Routes: `GET /api/containers` → `ContainerSummary[]`; `POST /api/containers/:id/:action` → 204 | 403 `{error:'protected', message:'Цей контейнер можна лише перезапустити'}` | 404 `{error:'not_found', message:'Контейнер не знайдено'}` | 400 на невідому дію.
- Мапінг: `project` ← мітка `com.docker.compose.project`, `service` ← `com.docker.compose.service`, `protected` ← `dashboard.protected === 'true'`, `kind` ← `dashboard.kind === 'minecraft' ? 'minecraft' : null`, `name` без провідного `/`.

- [ ] **5.1** Тести з фейковим `DockerLike`: `list()` мапить мітки й ім'я; `act(protectedId,'stop')` кидає `ProtectedContainerError`, а `'restart'` дозволено; `act('nope',…)` → `ContainerNotFoundError`; route `stop` на protected → 403 з текстом вище; route без сесії → 401.
- [ ] **5.2** Run → FAIL. **5.3** Реалізувати. **5.4** Run → PASS. Коміт `feat(server): docker containers and actions`.

---

### Task 6: Потоки логів і WebSocket-хаб

**Files:**
- Create: `apps/server/src/docker/logs.ts`, `ws/hub.ts`, тести `test/docker/logs.test.ts`, `test/ws/hub.test.ts`

**Interfaces:**
- Consumes: `ContainerService` (Task 5), `MetricsSampler` (Task 4), `ClientMessage`/`ServerMessage`/`Channel` (Task 2), `isAllowedOrigin`, сесія (Task 3).
- Produces:
  - `class LineSplitter { push(chunk: Buffer | string): string[]; flush(): string[] }` — ріже по `\n`, прибирає `\r` і ANSI-коди.
  - `streamLogs(docker: DockerLike, containerId: string, opts: { tail: number; onLines: (lines: string[]) => void }): Promise<() => void>` — `follow: true, stdout, stderr`; якщо `inspect().Config.Tty` false — `docker.modem.demuxStream`, інакше сирий потік; повертає функцію зупинки.
  - `class Hub { constructor(deps: { containers: ContainerService; sampler: MetricsSampler; docker: DockerLike; minecraft?: McService }); register(app: FastifyInstance): void; publish(channel: Channel, msg: ServerMessage): void }` — маршрут `GET /api/ws`. При підключенні: немає валідної сесії → `close(4401)`; `Origin` не в списку → `close(4403)`. `subscribe`: `metrics` (одразу `latest()`), `containers` (одразу `list()`), `logs:<id>` (останні 500 рядків, далі живі; один `streamLogs` на контейнер, спільний для всіх підписників, зупиняється коли підписників 0), `minecraft` (Task 8). Невалідне повідомлення → `{type:'error', message:'Невідоме повідомлення'}`.

- [ ] **6.1** Тести: `LineSplitter` склеює `"ab"`+`"c\nde\n"` у `['abc','de']` і чистить `\x1b[32m`; хаб через `app.injectWS('/api/ws', { headers })`: без cookie → закрито 4401; чужий Origin → 4403 (Review Focus 4); підписка `metrics` отримує знімок одразу; дві підписки на `logs:x` створюють один `streamLogs`, після двох `unsubscribe` стоп-функція викликана рівно раз.
- [ ] **6.2** Run → FAIL. **6.3** Реалізувати. **6.4** Run → PASS. Коміт `feat(server): log streams and websocket hub`.

---

### Task 7: Minecraft — розбір відповідей і побудова команд (чисті функції)

**Files:**
- Create: `apps/server/src/minecraft/{parse,commands}.ts`, `test/minecraft/{parse,commands}.test.ts`

**Interfaces:**
- Produces:
  - `stripFormatting(s: string): string` — прибирає `§.`.
  - `parseList(s: string): { online: number; max: number; names: string[] } | null`
  - `parsePos(s: string): { x: number; y: number; z: number } | null` (Math.floor)
  - `parseDimension(s: string): string | null`
  - `parseTps(s: string): number | null`
  - `class InvalidInputError extends Error { message: string }` (український текст для UI)
  - `assertNick(nick: string): string`; `buildTeleport(req: TeleportRequest): string`; `buildOp(nick): string`; `buildDeop(nick): string`; `buildKick(nick: string, reason?: string): string`; `buildSay(text: string): string`; `normalizeConsoleCommand(raw: string): string`

- [ ] **7.1** Тести (точні значення):
  - `parseList('There are 2 of a max of 20 players online: Oleh, Max')` → `{online:2,max:20,names:['Oleh','Max']}`; `'There are 0 of a max of 20 players online: '` → `names: []`; `'§6There are 1 of a max of 20 players online: §fMax'` → `names:['Max']`; сміття → `null`.
  - `parsePos('Oleh has the following entity data: [198.5d, 70.0d, -1012.3d]')` → `{x:198,y:70,z:-1013}`.
  - `parseDimension('Oleh has the following entity data: "minecraft:the_nether"')` → `'minecraft:the_nether'`.
  - `parseTps('Overall: 18.612 TPS (53.728 ms/tick)')` → `18.6` (1 знак); `'Overall : Mean tick time: 50.0 ms. Mean TPS: 20.000'` → `20`; `'Unknown command'` → `null`.
  - `buildTeleport({who:'Andrii',to:{player:'Max'}})` → `'tp Andrii Max'`; `{who:'Andrii',to:{x:212,y:64,z:-1034}}` → `'tp Andrii 212 64 -1034'`.
  - `buildKick('Oleh','афк\nдовго')` → `'kick Oleh афк довго'`; причина > 100 символів обрізається до 100; без причини → `'kick Oleh'`.
  - Відмови `InvalidInputError` (Review Focus 2): нік `'Ol eh'`, `'Ole;h'`, `'Олег'`, `''`, 17 символів; координати `NaN`, `Infinity`, `30000001`; `normalizeConsoleCommand('/time set day')` → `'time set day'`; з `\n` або довше 256 → відмова з `message: 'Команда має бути одним рядком до 256 символів'`; невалідний нік → `message: 'Нік може містити лише латинські літери, цифри і _ (до 16 символів)'`.
- [ ] **7.2** Run → FAIL. **7.3** Реалізувати. **7.4** Run → PASS. Коміт `feat(server): minecraft parsers and command builders`.

> Формат відповіді `neoforge tps` у 21.1.x звірити на живому сервері в Task 15; якщо відрізняється — додати рядок у тест і виправити regex.

---

### Task 8: Minecraft — сервіс, маршрути, канал

**Files:**
- Create: `apps/server/src/minecraft/{rcon,port-check,service}.ts`, `routes/minecraft.ts`, `test/minecraft/service.test.ts`
- Modify: `apps/server/src/ws/hub.ts` (канал `minecraft`, ехо команд у `logs:<mcId>`)

**Interfaces:**
- Consumes: `ContainerService.findByKind/act` (Task 5), функції Task 7, `Config.rcon/mcPort/mcDataDir`, `Hub.publish` (Task 6).
- Produces:
  - `interface Rcon { send(cmd: string): Promise<string>; close(): Promise<void> }`; `createRcon(cfg): Rcon` — ліниве підключення `rcon-client`, таймаут 3 с, при помилці скидає з'єднання й пробує знову на наступному `send`.
  - `isPortInUse(port: number, host = '127.0.0.1'): Promise<boolean>` — TCP connect з таймаутом 1 с.
  - `class McService extends EventEmitter { constructor(deps: { containers: ContainerService; rcon: Rcon; portInUse: (p:number)=>Promise<boolean>; readOps: () => Promise<string[]>; mcPort: number }); state(): McState; refresh(): Promise<McState>; startPolling(): void; stopPolling(): void; start(): Promise<void>; stop(): Promise<void>; restart(): Promise<void>; command(raw: string): Promise<string>; teleport(req: TeleportRequest): Promise<string>; op(nick): Promise<string>; deop(nick): Promise<string>; kick(nick, reason?): Promise<string> }` — події `'state'` (McState) і `'echo'` (`lines: string[]`: `['[Панель] <cmd>', ...рядки відповіді]`).
  - Логіка статусу: контейнер не знайдено → `missing`; `exited` з `exitCode` 0/143 → `stopped`, інакше `crashed`; `running` і RCON `list` не відповідає → `starting`; інакше `running`. Polling кожні 5 с лише коли є підписники каналу `minecraft`: `list` → для кожного ніка `data get entity <nick> Pos` і `… Dimension`; `neoforge tps`; `op` з `readOps()` (імена з `${mcDataDir}/ops.json`); пам'ять і ліміт — зі статистики контейнера.
  - `start()`: `missing` → `McNotCreatedError`; контейнер не працює, а `portInUse(mcPort)` → `McPortBusyError`. `stop()`/`restart()`: спершу `say Сервер зупиняється` (помилки ігноруються), далі `act(id,'stop'|'restart',{timeoutSec:120})`. Дії над гравцями й `command` при статусі ≠ `running` → `McNotReadyError`.
  - Routes (сесія обов'язкова): `GET /api/minecraft` → `McState`; `POST /api/minecraft/start|stop|restart` → 204; `POST /api/minecraft/command {command}` → `{output}`; `POST /api/minecraft/teleport` (TeleportRequest); `POST /api/minecraft/players/:nick/op|deop|kick` (`KickRequest`) → `{output}`. Коди: `McNotCreatedError` 404 `'Контейнер Minecraft не створено. На сервері: cd ~/server-dashboard/deploy/minecraft && docker compose up -d'`; `McPortBusyError` 409 `'Порт 25588 уже зайнятий: мабуть, запущено ./run.sh. Зупини його і спробуй знову'`; `McNotReadyError` 409 `'Сервер ще запускається'`; `InvalidInputError` 400 з його message.

- [ ] **8.1** Тести з фейками: RCON кидає на `list` при running-контейнері → `status: 'starting'`, `command()` → `McNotReadyError`, жодного виклику `rcon.send` для команд (Review Focus 1); `start()` при `findByKind → null` → 404-помилка; при stopped + `portInUse → true` → `McPortBusyError`, `act` не викликано (Review Focus 3); `exitCode: 1` → `crashed`; `op('Oleh')` надсилає `'op Oleh'` і емітить echo `['[Панель] op Oleh', 'Made Oleh a server operator']`; `stop()` надсилає `say Сервер зупиняється` і викликає `act(id,'stop',{timeoutSec:120})` навіть якщо `say` кинув; polling з 2 гравцями будує `players` з `op` за ops.json; маршрут `POST /api/minecraft/players/Ol%20eh/kick` → 400.
- [ ] **8.2** Run → FAIL. **8.3** Реалізувати; у хабі підписка `minecraft` стартує polling, остання відписка — зупиняє; `'echo'` публікується як `{type:'log', containerId: mcId, lines}` у `logs:<mcId>`.
- [ ] **8.4** Run → PASS. Коміт `feat(server): minecraft control over rcon`.

---

### Task 9: Схема сервісів

**Files:**
- Create: `apps/server/src/topology/topology.ts`, `routes/topology.ts`, `test/topology.test.ts`, `deploy/dashboard.config.json`

**Interfaces:**
- Consumes: `ContainerSummary[]`, `MetricsSnapshot` (host os/uptime), `Topology`.
- Produces:
  - `TopologyConfig { host: { label: string }; nodes: Array<{ id: string; label: string; side: 'left'|'right'; match?: { project?: string; kind?: 'minecraft' }; static?: { description: string }; planned?: true }> }` (zod), `loadTopologyConfig(path): Promise<TopologyConfig>` — файла немає → дефолт `{host:{label:'strlts-server'}, nodes:[]}`.
  - `buildTopology(cfg: TopologyConfig, containers: ContainerSummary[], host: { os: string; uptimeSec: number }): Topology` — вузли з конфігу в його порядку; контейнери, що не потрапили в жоден `match`, групуються за `project` (або власним ім'ям) і додаються на `side: 'left'` після сконфігурованих. `status`: усі running → `ok`; частина → `partial`; жоден (і total>0) → `down`; для `kind: minecraft` невиконаний → `stopped`. Захищені контейнери (панель, proxy) на схемі не показуються.
  - `GET /api/topology` → `Topology`.
- `deploy/dashboard.config.json`: host `strlts-server`; вузли `pokedrop` (match project `pokedrop-prod`, left), `minecraft` (match kind minecraft, label `Minecraft`, left), `tailscale` (static, description `Funnel для pokedrop`, right), `photos` (`Фото і відео`, planned, right), `ai` (`AI-хмара`, planned, right).

- [ ] **9.1** Тести: 5 running контейнерів `pokedrop-prod` → вузол `{status:'ok', running:5, total:5}`; один exited → `partial`; minecraft exited → `stopped`; невідомий проєкт `immich` з'являється ліворуч з `label: 'immich'`; protected-контейнер відсутній; planned-вузли мають `status: 'planned'`.
- [ ] **9.2** Run → FAIL. **9.3** Реалізувати. **9.4** Run → PASS. Коміт `feat(server): topology`.

---

### Task 10: Веб — каркас, стиль, вхід

**Files:**
- Create: `apps/web/{index.html,vite.config.ts,tsconfig.json}`, `src/{main,App}.tsx`, `src/styles/{tokens.css,index.css}`, `src/lib/{api,ws,format}.ts`, `src/components/ui/{button,dialog,input,segmented}.tsx`, `src/components/{AppShell,Cells,StatusSquare,ConfirmDialog}.tsx`, `src/pages/Login.tsx`, тести `apps/web/test/{Login,Cells,AppShell}.test.tsx`

**Interfaces:**
- Consumes: типи з `@sd/shared`, REST/WS з Task 3–9.
- Produces:
  - `api<T>(path: string, init?: { method?: 'GET'|'POST'; body?: unknown }): Promise<T>` — `credentials: 'same-origin'`; не-2xx → кидає `ApiRequestError { status: number; message: string }` (message з `ApiError.message` або `'Немає зв'язку з сервером'`); 401 → редірект на `/login`.
  - `useChannel<T>(channel: Channel): T | undefined` і `useLogLines(containerId: string | null, cap = 2000): string[]` поверх одного `SocketClient` (перепідключення 1 → 2 → 4 … ≤ 30 с; повторні підписки після reconnect); `useConnection(): 'online' | 'reconnecting'`.
  - `formatBytes(n): string` (`'2.4 GB'`), `formatUptime(sec): string` (`'1 год 25 хв'`, `'3 дн 4 год'`), `formatDimension(id): string` (`overworld`→`Overworld`, `the_nether`→`Nether`, `the_end`→`End`, інше — частина після `:`).
  - `<Cells value={0..1} count={14|20} />` — квадратні клітинки, заповнено `Math.round(value*count)`, `role="meter"` з `aria-valuenow` у відсотках.
  - `<StatusSquare tone="ok"|"off"|"bad" />`; `<ConfirmDialog title confirmLabel tone="danger" onConfirm>` на shadcn Dialog.
  - `<AppShell>`: ≥768px — шапка `strlts` (Unbounded) + вкладки «Огляд», «Minecraft», «Контейнери», «Журнали» + праворуч рядок стану; <768px — нижні вкладки. Під час reconnect у шапці «Відновлюю з'єднання…». Кнопка «Вийти» (у шапці; на телефоні — в кінці вкладки «Огляд») → `POST /api/auth/logout` → `/login`.
  - Маршрути: `/login`, `/`, `/minecraft`, `/containers`, `/logs/:containerId?`; усі, крім `/login`, за перевіркою `GET /api/auth/me`.
- Стиль: `tokens.css` — CSS-змінні з таблиці кольорів спеки §8 дослівно (`--bg:#1B2230` … `--console:#121823`), шрифти `@fontsource/unbounded` (500, 700), `@fontsource/golos-text` (400, 500, 600), `@fontsource/jetbrains-mono` (400). Tailwind 4 `@theme` посилається на змінні. shadcn-компоненти генеруються і переписуються: радіуси 6/8/10/12 за ієрархією (кнопки 8, вузли 10, великі панелі 12), без тіней, фокус — `outline: 2px solid var(--lamp)`. `prefers-reduced-motion` вимикає всі переходи.
- Екран входу: заголовок `strlts` (Unbounded), поле «Пароль», кнопка «Увійти»; помилка — текст з API під полем.

- [ ] **10.1** Тести: `Login` — невдала відповідь 401 показує «Неправильний пароль», успіх переходить на `/`; `Cells value={0.31} count={14}` має 4 заповнені клітинки і `aria-valuenow="31"`; `AppShell` у вузькому вікні (`matchMedia` мок) рендерить нижні вкладки.
- [ ] **10.2** Run `pnpm --filter web test` → FAIL. **10.3** Реалізувати; Vite dev proxy `/api` → `http://localhost:8090` (з `ws: true`); для локальної розробки в `DASHBOARD_ORIGINS` додати `http://localhost:5173`. **10.4** Run → PASS; `pnpm --filter web build` без помилок. Коміт `feat(web): shell, theme and login`.

---

### Task 11: Веб — Огляд

**Files:**
- Create: `apps/web/src/pages/overview/{OverviewPage,Meters,TopologyGraph,TopologyTree,NodePanel,HistoryCharts}.tsx`, тест `apps/web/test/overview.test.tsx`

**Interfaces:**
- Consumes: `useChannel('metrics'|'containers'|'minecraft')`, `GET /api/topology` (оновлювати при кожній зміні `containers`), `GET /api/metrics/history`, `POST /api/containers/:id/restart`, `POST /api/minecraft/start`, `<Cells>`, `<StatusSquare>`, `useLogLines`.
- Produces: сторінка за макетом `overview-b-schema-v2.html`:
  - `Meters` — CPU (`7 %`), «Пам'ять» (`2.4 з 31 GB`), «Диск» (`71 з 232 GB`), «Температура» (`35 °C`); `null` → «—».
  - `TopologyGraph` (≥768px): дві колонки вузлів, хаб у центрі (`host.label`, `Ubuntu 24.04, працює 1 год 25 хв`), лінії CSS-бордерами кольору `--wire`; вибраний вузол — рамка й лінія `--lamp`; planned — пунктир. Текст стану вузла: `ok` → «N контейнерів, усі працюють» (для 1 — «працює»), `partial` → «Працюють N з M», `down` → «Не працює», `stopped` → «Зупинений», planned → «заплановано», static → `description`.
  - `TopologyTree` (<768px): хаб, під ним вертикальне дерево; на вузлі Minecraft у стані `stopped`/`crashed` — кнопка «Запустити».
  - `NodePanel`: для project — контейнери (статус, `formatBytes`, «Перезапустити» → після успіху тост «Перезапущено»), «Перезапустити все», живий лог останнього вибраного контейнера, «Відкрити всі логи» → `/logs/:id`; для minecraft — стан і кнопки «Запустити»/«Зупинити», посилання на вкладку Minecraft; для static/planned — опис.
  - Рядок стану в шапці: усі `ok`/static → «Усе працює»; інакше «Усе працює, крім X» (один) або «Не працює: X, Y».
  - `HistoryCharts` під схемою: три лінійні графіки (CPU %, Пам'ять GB, Температура °C) за 24 год, лінія `--lamp`, без заливки-градієнта.

- [ ] **11.1** Тести (MSW або мок `api`/`useChannel`): вузол з `status:'partial', running:4, total:5` показує «Працюють 4 з 5»; рядок стану з єдиним `stopped` minecraft — «Усе працює, крім Minecraft»; `temperatureC: null` → «—»; клік по вузлу pokedrop відкриває панель з 5 кнопками «Перезапустити».
- [ ] **11.2** FAIL → **11.3** реалізувати → **11.4** PASS. Коміт `feat(web): overview with topology`.

---

### Task 12: Веб — Minecraft

**Files:**
- Create: `apps/web/src/components/Console.tsx`, `apps/web/src/pages/minecraft/{MinecraftPage,McHeader,CommandInput,PlayersList,TeleportForm}.tsx`, тест `apps/web/test/minecraft.test.tsx`

**Interfaces:**
- Consumes: `useChannel<McState>('minecraft')`, `useLogLines(state.containerId)`, маршрути `/api/minecraft/*` (Task 8), `formatDimension`, `formatUptime`, `formatBytes`, `<ConfirmDialog>`, `<Segmented>`.
- Produces: сторінка за макетом `minecraft-tab.html`:
  - `Console` — `@xterm/xterm` + `@xterm/addon-fit`, тема з токенів (`background: var(--console)`), лише читання; рядки `[Панель] …` підсвічені `--lamp`, `joined the game` — `--moss`, `WARN` — `--lamp`, `ERROR` — `--red`.
  - `McHeader`: назва «All the Mods», стан («Працює 3 год 12 хв» / «Запускається…» / «Зупинений» / «Впав» червоним / «Контейнер не створено»), кнопки: running → «Перезапустити», «Зупинити» (жовта); stopped/crashed → «Запустити» (жовта). Факти: «TPS 18.6», «Пам'ять 9.8 з 20 GB», «Гравців 3 з 20», «Порт 25588».
  - `CommandInput`: плейсхолдер «введи команду без /», Enter відправляє, вимкнено, якщо `status !== 'running'`; помилка API — під полем.
  - `PlayersList`: заголовок «Онлайн N з M»; рядок — квадрат з першою літерою ніка (колір з хешу ніка, 5 фіксованих тонів), нік, позначка «op», `Overworld, 212 / 64 / -1034`; клік розгортає «Телепортувати» (заповнює `TeleportForm.who`), «Видати op»/«Забрати op», «Кікнути» (червона) → `ConfirmDialog` «Кікнути Oleh?» з полем «Причина (необов'язково)» і кнопкою «Кікнути». Порожньо: «Нікого немає онлайн».
  - `TeleportForm`: «Кого» (вибір з онлайн-гравців), перемикач «До гравця» / «На координати», «До кого» або три поля x y z, кнопка «Телепортувати»; клієнтська валідація (ціле/десяткове, |v| ≤ 30 000 000) з текстом «Вкажи координати числами».
  - Мобільний: дві великі кнопки на всю ширину, консоль, поле команди; гравці й телепорт нижче.

- [ ] **12.1** Тести: при `status:'starting'` поле команди й кнопки дій вимкнені, видно «Запускається…»; «Кікнути» відкриває діалог і після підтвердження шле `POST /api/minecraft/players/Oleh/kick` з `{reason}`; `TeleportForm` з `x='abc'` показує «Вкажи координати числами» і не шле запит; гравець з `op:true` показує «Забрати op».
- [ ] **12.2** FAIL → **12.3** реалізувати → **12.4** PASS. Коміт `feat(web): minecraft tab`.

---

### Task 13: Веб — Контейнери і Журнали

**Files:**
- Create: `apps/web/src/pages/{ContainersPage,LogsPage}.tsx`, тест `apps/web/test/containers.test.tsx`

**Interfaces:**
- Consumes: `useChannel<ContainerSummary[]>('containers')`, `POST /api/containers/:id/:action`, `useLogLines`, `<Console>`.
- Produces:
  - `ContainersPage`: групи за `project` (без проєкту — «Окремі контейнери»), рядок: квадрат статусу, ім'я сервісу, `status` Docker, пам'ять, кнопки «Логи», «Перезапустити», «Зупинити»/«Запустити»; для `protected` кнопки «Зупинити» немає. «Зупинити» питає підтвердження «Зупинити <name>?».
  - `LogsPage`: вибір контейнера (select), `<Console>` з живим потоком, поле «Пошук у журналі» (фільтр по завантажених рядках, без урахування регістру, підсвітка збігів), кнопка «Пауза» / «Продовжити» (зупиняє автопрокрутку, не потік).

- [ ] **13.1** Тести: protected-контейнер не має «Зупинити»; пошук `error` лишає тільки рядки зі збігом; «Зупинити» без підтвердження запит не шле.
- [ ] **13.2** FAIL → **13.3** реалізувати → **13.4** PASS. Коміт `feat(web): containers and logs`.

---

### Task 14: Образ, compose, розгортання панелі

**Files:**
- Create: `deploy/{Dockerfile,compose.yml,.env.example,deploy.sh,README.md}`
- Modify: `.github/workflows/ci.yml` (вмикається крок `docker build`)

**Interfaces:**
- Consumes: усе з Task 1–13; `Config` (Task 3) — імена змінних.
- Produces:
  - `Dockerfile`: multi-stage на `node:24-bookworm-slim` (glibc — для готових бінарників `better-sqlite3`/`argon2`); збірка `pnpm --filter "./packages/**" --filter server --filter web build`; runtime: `USER node` (uid 1000), `WEB_DIST=/app/apps/web/dist`, `CMD ["node","apps/server/dist/main.js"]`.
  - `compose.yml` (проєкт `server-dashboard`):
    - `dashboard`: `build: { context: .., dockerfile: deploy/Dockerfile }`, `network_mode: host`, `env_file: .env`, томи `dashboard-data:/data`, `/:/host:ro`, `/home/maksym/minecraft-culture/allthemods:/mc:ro`, `./dashboard.config.json:/config/dashboard.config.json:ro`; `read_only: true`, `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit: 512m`, `restart: unless-stopped`, мітка `dashboard.protected=true`, healthcheck `GET http://127.0.0.1:8090/api/health` (маршрут з Task 3).
    - `socket-proxy`: `lscr.io/linuxserver/socket-proxy:<зафіксований тег>`, env з Global Constraints, `/var/run/docker.sock:/var/run/docker.sock:ro`, `ports: ["127.0.0.1:2375:2375"]`, `read_only: true`, `tmpfs: [/run]`, `restart: unless-stopped`, мітка `dashboard.protected=true`.
  - `.env.example`: `PORT=8090`, `DASHBOARD_PASSWORD_HASH=`, `SESSION_SECRET=` (згенерувати `openssl rand -hex 32`), `DASHBOARD_ORIGINS=http://192.168.0.222:8090,https://strlts-server.taila1be08.ts.net:8443`, `DOCKER_URL=http://127.0.0.1:2375`, `RCON_HOST=127.0.0.1`, `RCON_PORT=25575`, `RCON_PASSWORD=`, `MC_PORT=25588`.
  - `deploy.sh`: `git pull --ff-only` (пропускається з `--no-pull`), `docker compose -f deploy/compose.yml up -d --build --wait`, при невдачі — `docker compose logs --tail 100` і код 1; наприкінці `echo "deploy: done"`.
  - `README.md`: встановлення, кроки власника (нижче), відкат, «користуйся `docker compose stop`, а не `down`, для Minecraft».

- [ ] **14.1** Локально: `docker build -f deploy/Dockerfile .` → успіх; CI-крок `docker build` увімкнено. Коміт `feat(deploy): image and compose`.
- [ ] **14.2** Push гілки й PR у `main` — **лише після «так» від власника**. CI зелений → merge.
- [ ] **14.3** На сервері (Claude, без sudo): `git clone` у `~/server-dashboard`, `cp deploy/.env.example deploy/.env && chmod 600 deploy/.env`; власник вводить пароль у `pnpm hash-password` (на ПК) — хеш і `SESSION_SECRET` кладуться в `.env` (Claude не бачить пароля, лише хеш). `RCON_PASSWORD` — `openssl rand -hex 24`, той самий піде в Task 15.
- [ ] **14.4** `deploy/deploy.sh --no-pull`. Expected: `deploy: done`, обидва контейнери healthy.
- [ ] **14.5** Перевірки на сервері (Claude):
  - `curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:2375/containers/create` → `403`; `curl -s http://127.0.0.1:2375/containers/json` → JSON зі списком.
  - `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8090/api/containers` → `401`.
  - Після входу (cookie через `curl -c`) знімок метрик збігається з хостом у межах похибки: RAM з `free -b`, диск з `df -B1 /`, температура з `sensors`/`/sys/class/hwmon`, аптайм з `uptime -s`.
  - pokedrop: `curl -sI https://strlts-server.taila1be08.ts.net` → `200`.
- [ ] **14.6** **[власник, sudo]** `sudo ufw allow from 192.168.0.0/24 to any port 8090 proto tcp comment 'server-dashboard LAN'`. Перевірка: з ПК відкривається `http://192.168.0.222:8090`, вхід працює.
- [ ] **14.7** **[власник, sudo]** `sudo tailscale serve --bg --https=8443 http://127.0.0.1:8090`. Перевірка: `tailscale serve status` показує Funnel на 443 (як було) і serve на 8443 **без** Funnel; з телефона з Tailscale відкривається `https://strlts-server.taila1be08.ts.net:8443`. Відкат: `sudo tailscale serve --https=8443 off`.
- [ ] **14.8** Коміт README з фактичними кроками, якщо щось уточнилось. Рекомендація власнику (не блокує): закріпити `192.168.0.222` у DHCP роутера.

---

### Task 15: Переїзд Minecraft у Docker

**Files:**
- Create: `deploy/minecraft/{compose.yml,.env.example}`, розділ «Переїзд Minecraft» у `deploy/README.md`
- Modify (репо server-shell): `scripts/phase1/files/docker-lan-egress` (`BRIDGES=(pd-edge pd-egress mc-net)`, коментар і `Description` юніта — «Block pokedrop and minecraft containers …»)

**Interfaces:**
- Consumes: мітку `dashboard.kind=minecraft` (Task 5/8), `RCON_PASSWORD` з Task 14.3.
- Produces: `deploy/minecraft/compose.yml` (проєкт `minecraft`):
  - `minecraft`: `image: itzg/minecraft-server:<зафіксований тег>-java21`; `labels: { dashboard.kind: minecraft }`; `tty: true`, `stdin_open: true`; `restart: "no"`; `stop_grace_period: 120s`; `mem_limit: 20g`; `ports: ["25588:25588/tcp", "127.0.0.1:25575:25575/tcp"]`; `volumes: ["/home/maksym/minecraft-culture/allthemods:/data"]`; env: `EULA=TRUE`, `TYPE=NEOFORGE`, `VERSION=1.21.1`, `NEOFORGE_VERSION=21.1.259`, `UID=1000`, `GID=1000`, `INIT_MEMORY=8G`, `MAX_MEMORY=16G`, `JVM_XX_OPTS=<флаги з user_jvm_args.txt без -Xms/-Xmx>`, `SKIP_SERVER_PROPERTIES=true`, `SERVER_PORT=25588`, `ENABLE_RCON=true`, `RCON_PORT=25575`, `RCON_PASSWORD=${RCON_PASSWORD}`; `networks.default.driver_opts: { com.docker.network.bridge.name: mc-net }`.
  - Рішення: `SKIP_SERVER_PROPERTIES=true`, щоб образ не переписав `server-port`, `online-mode` та інше. RCON вмикається руками в `server.properties` (крок 15.3). Перед кроком 15.4 звірити з документацією itzg: (а) `SKIP_SERVER_PROPERTIES` справді нічого не пише; (б) з `TYPE=NEOFORGE` і наявною інсталяцією 21.1.259 образ не перевстановлює сервер і не чіпає `mods/`; (в) healthcheck образу ходить на `SERVER_PORT`. Якщо щось не так — підлаштувати env (наприклад, `TYPE=CUSTOM` з наявним стартовим скриптом) і записати рішення в README.

- [ ] **15.1** Підготовка (Claude): compose і `.env.example` (`RCON_PASSWORD=`), README-розділ; коміт `feat(deploy): minecraft container`. Зміна `docker-lan-egress` у server-shell. Push/PR — після «так» власника.
- [ ] **15.2** На сервері (Claude): `pgrep -af java` порожній; `ss -tln | grep 25588` порожній. `mkdir -p ~/backups && cp -a ~/minecraft-culture/allthemods/world ~/backups/world-pre-docker-20261209` (≈11 GB); перевірка `du -sh` обох збігається.
- [ ] **15.3** На сервері (Claude): копія `server.properties` → `server.properties.pre-docker`; змінити лише `enable-rcon=true`, `rcon.port=25575`, `rcon.password=<RCON_PASSWORD>`. `diff` показує рівно ці 3 рядки. `deploy/minecraft/.env` з `RCON_PASSWORD`, `chmod 600`.
- [ ] **15.4** `cd ~/server-dashboard/deploy/minecraft && docker compose up -d`; `docker logs -f` до рядка `Done (`. Expected: немає завантаження/перевстановлення NeoForge і модів, у лозі `470` модів (або та сама кількість, що в `logs/latest.log` до переїзду), `online-mode` не змінився (`grep online-mode server.properties` → `false`).
- [ ] **15.5** Перевірка з власником: власник заходить у гру на `192.168.0.222:25588` (і друг ззовні, якщо є), світ і база на місці; `docker exec minecraft-minecraft-1 rcon-cli list` відповідає. Звірити формат `neoforge tps` з тестом Task 7 (виправити, якщо відрізняється — окремий коміт).
- [ ] **15.6** **[власник, sudo]** Оновити правило LAN: `sudo install -m 755 ~/hardening/files/docker-lan-egress /usr/local/sbin/docker-lan-egress && sudo systemctl restart docker-lan-egress` (файл скопіювати на сервер у `~/hardening/files/`). Перевірка: `sudo iptables -S DOCKER-USER | grep mc-net` — DROP для 192.168/16, 10/8, 100.64/10, 169.254/16; з контейнера `docker exec minecraft-minecraft-1 bash -c 'timeout 3 bash -c "</dev/tcp/192.168.0.1/80"'` → помилка/таймаут; гравці з LAN і Tailscale заходять як раніше (відповіді дозволені `ESTABLISHED,RELATED`).
- [ ] **15.7** Відкат (записати в README, виконувати лише за потреби): `docker compose stop`, `cp server.properties.pre-docker server.properties`, далі `./run.sh` як раніше.
- [ ] **15.8** Видалити `~/backups/world-pre-docker-20261209` — лише коли власник скаже, що все гаразд.

---

### Task 16: Приймання за спекою §9

- [ ] **16.1** З ПК у LAN: вхід; цифри огляду збігаються з `free`/`df`/`sensors` на хості; графіки наповнюються (через годину — 60 точок).
- [ ] **16.2** З телефона через Tailscale: те саме за адресою `:8443`; нижні вкладки, дерево замість схеми.
- [ ] **16.3** Minecraft з панелі: «Запустити» → у консолі старт, стан «Запускається…» → «Працює»; гравці видно з координатами; op / забрати op / кік з причиною / телепорт до гравця й на координати — працюють і з'являються в консолі як `[Панель] …`; «Зупинити» → `Saving the game` у консолі, `docker inspect` exit code 0 або 143.
- [ ] **16.4** Перезапуск `pokedrop-prod-web` з панелі → контейнер healthy, `https://strlts-server.taila1be08.ts.net` → 200.
- [ ] **16.5** Безпека: з мобільного інтернету без Tailscale `http://<публічна IP>:8090` і `:8443` не відкриваються; `curl -X POST 127.0.0.1:2375/containers/create` → 403; `git grep -nE 'RCON_PASSWORD=.+|DASHBOARD_PASSWORD_HASH=.+|SESSION_SECRET=.+'` у репо — лише порожні значення в `*.example`.
- [ ] **16.6** Дописати в `M:\projects\server-shell\docs\server-audit-2026-12-09.md` розділ «Панель керування» (що відкрито, де, як відкотити). Звіт власнику.
