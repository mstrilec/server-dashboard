# Панель strlts v2 «Скло» — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перемалювати панель strlts у стилі «Скло» з шістьма темами й анімаціями. Додати світ Minecraft у шапці, настрій сервера, навантаження по контейнерах, SMART, історію Minecraft і нічний перезапуск за розкладом.

**Architecture:** Наявна панель (Fastify + React у контейнері з `network_mode: host`) переробляється на місці. Теми — CSS-блоки `[data-theme]`, нові дані йдуть через нові сервіси бекенду, REST і один новий WS-канал `world`. Історія Minecraft збирається з `/mc/logs` (лише читання) у SQLite. SMART читається з файла, який пише root-таймер на хості.

**Tech Stack:** TypeScript, pnpm, Node 24, Fastify 5, dockerode (через socket-proxy), `rcon-client`, `better-sqlite3`, zod; React 19 + Vite, Tailwind 4, TanStack Query, Recharts, `@xterm/xterm`, `lucide-react`, `@fontsource/jetbrains-mono`; Vitest + Testing Library.

**Spec:** `M:\projects\server-shell\docs\superpowers\specs\2026-12-10-dashboard-glass-redesign-design.md` (у Task 1 копіюється в репо). Макет: `M:\projects\server-shell\.superpowers\brainstorm\1506-1796917948\content\rice-directions.html`, варіант A. Звідти беруться розкладка Огляду, SVG гір, матриці персонажа, ASCII Ubuntu й значення палітр.

**Де працюємо:** `M:\projects\server-dashboard`, гілка `feat/v2-glass` від `main`. Сервер: `ssh -i ~/.ssh/pokedrop_server maksym@192.168.0.222`, без sudo. Кроки **[власник, sudo]** виконує власник. Тести: `pnpm test` (усе), `pnpm --filter server test <шлях>`, `pnpm --filter web test <шлях>`. Перед кожним комітом: `pnpm lint && pnpm typecheck`.

## Global Constraints

- Жодних секретів у git. Нових секретів немає; нові змінні: `TIMEZONE=Europe/Kyiv`, `MC_LOG_TZ=UTC`, `SMART_PATH=/smart/nvme0.json` (усі з такими типовими значеннями в `loadConfig`).
- Права socket-proxy не змінюються. Нових портів немає. Новий том панелі: `/var/lib/strlts-smart:/smart:ro`. Каталог Minecraft лишається `/mc:ro`.
- Не чіпати: Funnel 443, порти 25588 / інвертора, роутер, `online-mode=false`, `server.properties`. Minecraft лише `stop` / `restart`, ніколи `down`.
- Усі часи в інтерфейсі й розкладі — за `Europe/Kyiv`. Час у журналах Minecraft — UTC.
- Інтерфейс українською, малими літерами в заголовках вікон, без ВЕРХНЬОГО РЕГІСТРУ. Шрифт JetBrains Mono скрізь. Unbounded і Golos Text видаляються.
- Теми: `catppuccin` (за замовчуванням), `rosepine`, `tokyo`, `gruvbox`, `nord`, `latte`. Ключ `localStorage`: `strlts.theme`.
- Змінні теми: `--bg --bg2 --s0 --s1 --line --tx --sub --mut --ac --ac2 --ok --warn --bad --info --c2`. Контраст на «фоні вікна» = `mix(bg 72%, s1)`: `tx`, `sub` ≥ 4.5, `mut` ≥ 3.0.
- Головна дія — `--ac`, руйнівна — `--bad`. Анімації лише через transform / opacity, `backdrop-filter` не анімувати; `prefers-reduced-motion: reduce` вимикає всі анімації.
- Брейкпоінти: телефон < 768 px (одна колонка, лише док), ПК ≥ 1024 px (бокове меню + док).
- Нік гравця: `^[A-Za-z0-9_]{1,16}$` (як у v1).
- Push, PR, merge і розгортання — лише після «так» власника.

## Review Focus

1. **Ротація `latest.log` о ~00:06 UTC, поки панель працює.** Жодна подія не губиться й не дублюється. Тест у Task 19.
2. **Minecraft зупинений або RCON мовчить.** Бар показує `mc вимкнено`, TPS-семплер і світ не пишуть помилок кожні 30–60 с (один warn на зміну стану). Тести в Task 9 і Task 20.
3. **`localStorage` кидає (Safari private) або тема з невідомим id.** Тема за замовчуванням, жодного падіння. Тест у Task 2.
4. **Панель перезапустилась о 04:57 посеред відліку.** Того вечора перезапуску немає і подвійного теж. Тест у Task 23.
5. **Файл SMART напівзаписаний / невалідний JSON / без розділу NVMe.** Вікно «звіт не читається», решта панелі працює. Тест у Task 15.

---

## Структура файлів (нове й суттєво змінене)

```
packages/shared/src/  time.ts  world.ts  smart.ts  history.ts  schedule.ts  system.ts  (+containers.ts, ws.ts; topology.ts видаляється)
apps/server/src/
  system/info.ts                      routes/system.ts
  minecraft/world.ts  minecraft/tps.ts  minecraft/schedule.ts      routes/schedule.ts
  docker/stats.ts  docker/container-history.ts                    (+docker/containers.ts, routes/containers.ts)
  disk/smart.ts                       routes/disk.ts
  history/parse.ts  history/store.ts  history/ingest.ts           routes/history.ts
  (topology/, routes/topology.ts — видаляються)
apps/web/src/
  styles/themes.css  styles/tokens.css  styles/motion.css  lib/theme.ts  lib/time.ts  lib/mood.ts
  components/glass/{Wallpaper,Window,Sparkline,Bar,StatusDot,PixelSprite,Sky}.tsx  components/glass/sprites.ts
  components/shell/{TopBar,SideNav,Dock,ThemePalette}.tsx  (AppShell.tsx переписується)
  pages/overview/{OverviewPage,Neofetch,HostWindow,NetworkWindow,McWidget,TopContainers,MoodWindow,ScheduleWidget,SmartRow,HistoryCharts}.tsx
  pages/minecraft/ScheduleWindow.tsx  pages/history/{HistoryPage,PlayerHours,ActivityGrid,TpsChart,EventFeed,ChatLog,PlayerCard}.tsx
deploy/  compose.yml (том, env)  smart/{install.sh,strlts-smart.service,strlts-smart.timer}
```

---

## Етап 1. Редизайн «Скло» і теми

### Task 1: Гілка й документи

**Files:** Create: `docs/superpowers/specs/2026-12-10-dashboard-glass-redesign-design.md`, `docs/superpowers/plans/2026-12-10-dashboard-glass-redesign.md` (копії з server-shell).

- [ ] **1.1** `git switch main && git pull --ff-only && git switch -c feat/v2-glass`. Скопіювати спеку й план.
- [ ] **1.2** `pnpm install && pnpm test`. Expected: усе зелене, як на `main`.
- [ ] **1.3** Коміт `docs: v2 glass redesign spec and plan`.

### Task 2: Теми й токени

**Files:**
- Create: `apps/web/src/styles/themes.css`, `apps/web/src/lib/theme.ts`, `apps/web/test/theme.test.ts`
- Modify: `apps/web/src/styles/tokens.css` (повністю), `apps/web/src/styles/index.css` (`@theme inline`, шрифти), `apps/web/index.html` (inline-скрипт), `apps/web/package.json` (прибрати `@fontsource/unbounded`, `@fontsource/golos-text`; додати ваги JetBrains Mono 300/400/500/700), `apps/web/src/main.tsx` (імпорти шрифтів)

**Interfaces:**
- Produces:
  - `export const THEMES: ReadonlyArray<{ id: ThemeId; name: string; dots: [string, string, string] }>` у порядку з Global Constraints, назви: `catppuccin`, `rosé pine`, `tokyo night`, `gruvbox`, `nord`, `catppuccin latte`.
  - `type ThemeId = 'catppuccin'|'rosepine'|'tokyo'|'gruvbox'|'nord'|'latte'`; `DEFAULT_THEME: ThemeId = 'catppuccin'`.
  - `readStoredTheme(): ThemeId` (try/catch, невідоме → дефолт); `applyTheme(id: ThemeId, opts?: { persist?: boolean }): void` (ставить `document.documentElement.dataset.theme`, за `persist` пише `strlts.theme`, диспатчить `window` подію `'strlts:theme'`); `useTheme(): [ThemeId, (id: ThemeId) => void]`.
  - `themes.css`: блок `[data-theme="<id>"]` з 15 змінними для кожної теми. Значення — з макета; `--mut` підібрати під контраст (Step 2.3). `:root` без `data-theme` = catppuccin.
  - `tokens.css`: похідні змінні `--glass: color-mix(in srgb, var(--bg) 72%, transparent)`, `--glass-line: color-mix(in srgb, var(--line) 55%, transparent)`, `--on-ac` (текст на акценті: `var(--bg)`), `--ac-soft: color-mix(in srgb, var(--ac) 18%, transparent)`, `--console: var(--bg2)`. Перехід кольорів: `html { transition: background-color .25s, color .25s }`.
  - Tailwind `@theme inline`: `--color-{bg,bg2,s0,s1,line,tx,sub,mut,ac,ac2,ok,warn,bad,info,c2,glass}`; `--font-mono`, `--font-sans` = JetBrains Mono. **Тимчасові аліаси** старих імен (`raise`→`s0`, `raise-2`→`s1`, `wire`→`line`, `text`→`tx`, `mute`→`mut`, `lamp`→`ac`, `moss`→`ok`, `red`→`bad`, `control`→`s1`, `on-lamp`→`on-ac` тощо), щоб v1-сторінки збиралися до Task 8. Видаляються в Task 8.
  - `index.html`: inline-скрипт до CSS, що читає `strlts.theme` у try/catch і ставить `data-theme`, якщо id з білого списку.

- [ ] **2.1** Тести `theme.test.ts`:
  - для кожного `THEMES[i].id` у `themes.css` є блок `[data-theme="id"]` з усіма 15 змінними, і навпаки (`fs.readFileSync` + regex);
  - контраст: для кожної теми `ratio(tx, mix(bg,.72,s1)) >= 4.5`, те саме для `sub`, а `ratio(mut, …) >= 3.0` (WCAG relative luminance; `mix` — лінійне змішування sRGB-каналів);
  - `readStoredTheme()`: `localStorage.getItem` кидає → `'catppuccin'`; `'nope'` → `'catppuccin'`; `'nord'` → `'nord'`;
  - `applyTheme('gruvbox', { persist: true })` → `dataset.theme === 'gruvbox'`, `localStorage['strlts.theme'] === 'gruvbox'`, подія `strlts:theme` надіслана.
- [ ] **2.2** Run `pnpm --filter web test theme` → FAIL.
- [ ] **2.3** Реалізувати. Для тем, що не проходять `mut` (очікувано: tokyo, latte, catppuccin), зсувати `mut` по світлоті (для latte — темніше) мінімально до проходу й записати підібране значення в CSS з коментарем `/* підібрано під контраст 3:1 */`.
- [ ] **2.4** Run `pnpm --filter web test` → PASS (теми й старі тести). `pnpm --filter web build` без помилок.
- [ ] **2.5** Коміт `feat(web): themes and glass tokens`.

### Task 3: Палітра тем

**Files:** Create: `apps/web/src/components/shell/ThemePalette.tsx`, `apps/web/test/ThemePalette.test.tsx`

**Interfaces:**
- Consumes: `THEMES`, `useTheme`, `applyTheme` (Task 2); Radix Dialog з `components/ui/dialog.tsx`.
- Produces: `<ThemePalette open: boolean; onOpenChange(open: boolean) />`. `useThemePaletteHotkeys(setOpen)`: `Esc` (якщо немає іншого відкритого `[role=dialog]` і фокус не в `input/textarea`) і `Ctrl+K` / `Cmd+K` відкривають.
- Поведінка: поле «тема…» фільтрує за назвою; стрілки рухають виділення; наведення або виділення **попередньо застосовує** тему (`applyTheme(id)` без persist); Enter / клік — `applyTheme(id, { persist: true })` і закриває; Esc / закриття без вибору повертає тему, що була до відкриття. Рядок: назва, три кружечки `dots`, ✓ біля поточної.

- [ ] **3.1** Тести: введення `ro` лишає тільки `rosé pine`; `ArrowDown` + `Enter` зберігає другу тему; наведення на `nord` міняє `dataset.theme` на `nord`, а `Escape` повертає попередню й нічого не зберігає; `Ctrl+K` відкриває палітру; `Esc` при фокусі в `<input>` поза палітрою її не відкриває.
- [ ] **3.2** FAIL → **3.3** реалізувати → **3.4** PASS. Коміт `feat(web): theme palette`.

### Task 4: Скляні примітиви й рух

**Files:** Create: `apps/web/src/components/glass/{Wallpaper,Window,Sparkline,Bar,StatusDot}.tsx`, `apps/web/src/styles/motion.css`, `apps/web/test/glass.test.tsx`. Modify: `apps/web/package.json` (+`lucide-react`).

**Interfaces:**
- Produces:
  - `<Wallpaper />` — `position: fixed; inset: 0; z-index: -1`, SVG 3 шари гір з макета A (`viewBox 0 0 1440 860`, `preserveAspectRatio="xMidYMax slice"`), заливки `var(--bg2)` → `var(--s0)` → `var(--s1)` і градієнт неба.
  - `<Window title?: ReactNode; actions?: ReactNode; index?: number; className?; children />` — `<section>` з класом `glass-window` (скло, рамка, радіус 14, тінь, `backdrop-filter: blur(14px) saturate(1.2)`; < 768 px `blur(8px)`; `@supports not (backdrop-filter: blur(1px))` → фон `var(--bg)` 94 %). Анімація `win-in` із затримкою `index * 60ms` (≤ 7 вікон → ≤ 450 мс). Заголовок — `<h2>` у моноширинному стилі. Наведення: рамка `var(--line)` на повну непрозорість за 150 мс.
  - `sparkPoints(values: number[], w: number, h: number, max?: number): string` (експортується для тестів) і `<Sparkline values: number[]; max?: number; height?: number; color?: string; label: string />` — SVG `polyline`, `role="img"`, `aria-label={label}`.
  - `<Bar value: number /* 0..1 */; tone?: 'ac'|'ok'|'warn'|'bad'; label: string />` — `role="meter"`, `aria-valuenow` у %.
  - `<StatusDot tone: 'ok'|'warn'|'bad'|'off' />`.
  - `motion.css`: keyframes `win-in`, `blink`, `bob`, `shake`, `zzz`, `rain`, `flash`; `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`.

- [ ] **4.1** Тести: `sparkPoints([0,50,100], 100, 20, 100)` → `'0.0,19.0 50.0,10.0 100.0,1.0'` (відступ 1 px зверху й знизу); `<Bar value={0.364}>` має `aria-valuenow="36"`; `<Window index={3}>` має `style.animationDelay === '180ms'`; `<Sparkline values={[]}>` рендериться без падіння (порожній `polyline`).
- [ ] **4.2** FAIL → **4.3** реалізувати → **4.4** PASS. Коміт `feat(web): glass primitives and motion`.

### Task 5: Каркас — бар, меню, док, вхід

**Files:**
- Create: `apps/web/src/components/shell/{TopBar,SideNav,Dock}.tsx`, `apps/web/src/lib/time.ts`, `packages/shared/src/time.ts`, `packages/shared/test/time.test.ts`
- Modify: `apps/web/src/components/AppShell.tsx` (повністю), `apps/web/src/App.tsx` (маршрут `/history` із заглушкою «скоро», прибрати `HeaderStatus` / `useTopology*`), `apps/web/src/pages/Login.tsx`, `apps/web/test/{AppShell,Login}.test.tsx`

**Interfaces:**
- Produces:
  - `packages/shared/src/time.ts`: `zonedParts(at: number, tz: string): { year; month; day; hour; minute; second; weekday: 0..6 /* 0 = неділя */ }` (через `Intl.DateTimeFormat(..., { timeZone, hourCycle: 'h23' })`); `zonedToUtc(year, month /* 1–12 */, day, hour, minute, tz): number` (для неіснуючого локального часу — перший валідний момент після, тобто +1 год; для неоднозначного — перший); `dayKey(at, tz): 'YYYY-MM-DD'`. Реекспорт з `index.ts`.
  - `web/lib/time.ts`: `formatBarClock(at, tz): string` → `'чт, 10 гру  17:25'` (дні `нд пн вт ср чт пт сб`, місяці `січ лют бер кві тра чер лип сер вер жов лис гру`); `useNow(intervalMs = 1000): number`; `UI_TZ = 'Europe/Kyiv'` (до Task 6, далі з `/api/system`).
  - `<AppShell>`: `<Wallpaper/>`, `<TopBar/>`, ≥ 1024 px `<SideNav/>` + `<Dock/>`, < 1024 px лише `<Dock/>` (fixed bottom, `padding-bottom: env(safe-area-inset-bottom)`); `<ThemePalette>` і хоткеї; `main` з відступами під бар і док.
  - Вкладки (спільний масив у `AppShell.tsx`): `[{ n:1, to:'/', label:'Огляд' }, { n:2, to:'/minecraft', label:'Minecraft' }, { n:3, to:'/containers', label:'Контейнери' }, { n:4, to:'/logs', label:'Журнали' }, { n:5, to:'/history', label:'Історія' }]`; іконки lucide.
  - `<TopBar>`: лого `strlts`, воркспейси 1–5 (`aria-label` = назва, активний — залитий `--ac`), годинник по центру, праворуч з `useChannel('metrics')`: `cpu N%`, `ram N%`, `disk N%`, `N°C` (null → `—`), слот `world` (до Task 10 — нічого). < 768 px: лого, годинник, слот персонажа (Task 11), іконка світу. Під час reconnect — «відновлюю з'єднання…» замість статів.
  - `<SideNav>`: вкладки, роздільник, «Теми» (відкриває палітру), «Вийти» (`POST /api/auth/logout` → `/login`).
  - `Login`: скляна картка по центру над `<Wallpaper/>`, рядок `strlts login:` і поле пароля, кнопка «Увійти», помилка під полем (як у v1).

- [ ] **5.1** Тести: `zonedParts(Date.UTC(2026,11,10,15,25), 'Europe/Kyiv')` → `hour 17, minute 25, weekday 4`; `zonedToUtc(2026,3,29,3,30,'Europe/Kyiv')` (неіснуючий час) → `Date.UTC(2026,2,29,1,30)`; `zonedToUtc(2026,10,25,3,30,'Europe/Kyiv')` (неоднозначний) → `Date.UTC(2026,9,25,0,30)`; `formatBarClock(Date.UTC(2026,11,10,15,25),'Europe/Kyiv')` → `'чт, 10 гру  17:25'`; `AppShell` при 375 px рендерить док з 5 посиланнями й без бокового меню, при 1280 px — обидва; активна вкладка має `aria-current="page"`; `Login` з 401 показує «Неправильний пароль».
- [ ] **5.2** FAIL → **5.3** реалізувати → **5.4** PASS. Коміт `feat(web): glass shell, top bar and login`.

### Task 6: Дані для neofetch

**Files:** Create: `packages/shared/src/system.ts`, `apps/server/src/system/info.ts`, `apps/server/src/routes/system.ts`, `apps/server/test/system.test.ts`. Modify: `apps/server/src/config.ts` (+`timezone`, `mcLogTz`, `smartPath`), `apps/server/src/app.ts`, `apps/server/src/main.ts`.

**Interfaces:**
- Produces:
  - `SystemInfo { hostname: string; user: 'maksym'; kernel: string|null; dockerVersion: string|null; timezone: string }` (zod).
  - `readSystemInfo(deps: { readFile(p: string): Promise<string>; dockerVersion(): Promise<string|null>; hostname(): string; timezone: string }): Promise<SystemInfo>` — kernel з `/proc/sys/kernel/osrelease` (trim; помилка → null); `dockerVersion` через `docker.version()` проксі (помилка → null). Кеш 10 хв.
  - `GET /api/system` → `SystemInfo` (сесія).
  - `Config`: `timezone` (`TIMEZONE`, дефолт `Europe/Kyiv`), `mcLogTz` (`MC_LOG_TZ`, `UTC`), `smartPath` (`SMART_PATH`, `/smart/nvme0.json`).

- [ ] **6.1** Тести: фейки → `{ kernel: '6.8.0-155-generic', dockerVersion: '29.10.1', … }`; `readFile` кидає → `kernel: null`; без сесії → 401; `loadConfig` без `TIMEZONE` → `'Europe/Kyiv'`.
- [ ] **6.2** FAIL → **6.3** реалізувати → **6.4** PASS. Коміт `feat(server): system info for neofetch`.

### Task 7: Огляд «Скло»

**Files:**
- Create: `apps/web/src/pages/overview/{Neofetch,HostWindow,NetworkWindow,McWidget,TopContainers}.tsx`
- Modify: `OverviewPage.tsx` (повністю), `HistoryCharts.tsx` (стиль), `apps/web/test/overview.test.tsx`
- Delete: `TopologyGraph.tsx`, `TopologyTree.tsx`, `NodePanel.tsx`, `topology.tsx`, `Meters.tsx`, `components/Cells.tsx` (+тест), `components/StatusSquare.tsx`; сервер: `topology/`, `routes/topology.ts`, `test/topology.test.ts`, поле `topology` в `AppDeps`, `TOPOLOGY_CONFIG` у config / compose / `.env.example`, `deploy/dashboard.config.json`; shared: `topology.ts`.

**Interfaces:**
- Consumes: `Window`, `Sparkline`, `Bar`, `StatusDot` (Task 4); `useChannel('metrics'|'containers'|'minecraft')`; `GET /api/system` (Task 6); `GET /api/metrics/history`; `POST /api/minecraft/start|stop|restart` (v1).
- Produces (розкладка ≥ 1024 px — сітка 12 колонок за макетом A; < 768 px — одна колонка в порядку: HostWindow, McWidget, Mood, TopContainers, Schedule, Neofetch, Network, HistoryCharts):
  - `Neofetch`: `❯ neofetch`, ASCII Ubuntu з макета (константа `UBUNTU_ART`), `user@hostname`, рядки `os`, `kernel`, `uptime`, `docker` (`29.10.1 · N контейнерів`), `cpu` (`model (cores)`), `memory` (`11.2 / 31 GiB`), `disk` (`90 / 232 GB`), `nvme` (слот під Task 15), рядок 8 кольорових плашок (`s0 bad ok warn info ac c2 tx`), курсор, що блимає.
  - `HostWindow`: CPU число + `Sparkline` останніх 60 знімків (буфер у компоненті), RAM і DISK `Bar`, слот рядка NVMe.
  - `NetworkWindow`: `↑ tx  ↓ rx` (`formatRate(bps)` → `'1.2 MB/s'`) і `Sparkline` суми.
  - `McWidget`: стан (як `McHeader` v1: «працює 3 год» / «запускається…» / «зупинений» / «впав»), TPS, «N з M», аватари-літери онлайн-гравців (колір з хешу ніка, 5 тонів `ac ok warn info c2`), кнопки `Запустити` (`--ac`) або `Перезапустити` + `Зупинити` (`--ac`), слот неба (Task 10).
  - `TopContainers`: 6 контейнерів з найбільшою пам'яттю (до Task 13 — пам'ять; після — CPU), посилання «усі контейнери» → `/containers`.
  - `HistoryCharts`: три графіки за 24 год у кольорах теми (`stroke: var(--ac)`), у окремому `Window`.

- [ ] **7.1** Тести: `Neofetch` з `kernel: null` показує `—`; `HostWindow` з `temperatureC: null` не падає; `McWidget` у `stopped` показує одну кнопку «Запустити», у `running` — «Перезапустити» і «Зупинити»; `TopContainers` сортує за пам'яттю й обрізає до 6; `formatRate(1_234_567)` → `'1.2 MB/s'`; захищених контейнерів (`protected: true`) у `TopContainers` немає.
- [ ] **7.2** FAIL → **7.3** реалізувати, видалити схему (сервер, shared, web, deploy) → **7.4** `pnpm test && pnpm typecheck` PASS (тести схеми видалені разом з кодом). Коміт `feat(web): glass overview, drop topology`.

### Task 8: Minecraft, Контейнери, Журнали «Скло» + кінець етапу 1

**Files:** Modify: `pages/minecraft/*`, `pages/containers/ContainersPage.tsx`, `pages/logs/LogsPage.tsx`, `components/Console.tsx`, `components/ui/{button,input,segmented,dialog}.tsx`, `components/{ConfirmDialog,Toast,ErrorNotice}.tsx`, `styles/index.css` (видалити тимчасові аліаси з Task 2), тести `minecraft.test.tsx`, `containers.test.tsx`.

**Interfaces:**
- Consumes: примітиви Task 4; подія `strlts:theme` (Task 2).
- Produces:
  - Усі сторінки складені з `Window` з фіксованою розкладкою: Minecraft — стан (ширина 8/12), гравці (4/12), консоль (8/12), телепорт (4/12), слот світу й розкладу (Task 10, 24); Контейнери — одне вікно на Compose-проєкт; Журнали — одне вікно на всю висоту.
  - `Console`: тема xterm з `getComputedStyle(document.documentElement)` (`background: --bg2`, `foreground: --tx`, `cursor: --ac`, `selection: --ac-soft`), перезастосовується на `strlts:theme`. Підсвітки рядків v1 (`[Панель]` → `--ac`, `joined the game` → `--ok`, `WARN` → `--warn`, `ERROR` → `--bad`).
  - Кнопки: `variant: 'default'|'primary'|'danger'` → `s0` / `ac` / `bad`, радіус 8, фокус `outline: 2px solid var(--ac)`.

- [ ] **8.1** Оновити тести v1 під нову розмітку без зміни перевіреної поведінки (вимкнені дії в `starting`, діалог кіку, валідація телепорту, protected без «Зупинити», пошук у журналі). Додати: `Console` після `applyTheme('gruvbox')` викликає `terminal.options.theme = …` з `background` теми gruvbox (мок xterm).
- [ ] **8.2** FAIL → **8.3** реалізувати; `grep -rn "lamp\|moss\|raise\|Unbounded\|Golos" apps/web/src` → порожньо → **8.4** `pnpm test && pnpm lint && pnpm typecheck && pnpm build` PASS.
- [ ] **8.5** Ручна перевірка в браузерній панелі (`pnpm --filter web dev` + `pnpm --filter server dev` з тестовим `.env` локально, або на сервері після 8.7): усі 6 тем на кожній вкладці; ширина 375 px — без горизонтального скролу, док не закриває останнє вікно; увімкнений `prefers-reduced-motion` — нічого не рухається.
- [ ] **8.6** Коміт `feat(web): glass minecraft, containers and logs`.
- [ ] **8.7** **Етап 1 — розгортання (після «так» власника):** push, PR у `main`, CI зелений, merge; на сервері `cd ~/server-dashboard && git pull --ff-only && deploy/deploy.sh --no-pull` → `deploy: done`. Перевірка: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8090/api/system` → `401`; власник відкриває панель з ПК і телефона, перемикає теми.

---

## Етап 2. Віджети: світ, настрій, контейнери, SMART

### Task 9: Світ Minecraft — сервер

**Files:** Create: `packages/shared/src/world.ts`, `apps/server/src/minecraft/world.ts`, `apps/server/test/minecraft/world.test.ts`. Modify: `packages/shared/src/ws.ts` (канал `'world'`, повідомлення `{ type: 'world', data: WorldState }`), `apps/server/src/ws/hub.ts`, `apps/server/src/main.ts`.

**Interfaces:**
- Produces:
  - `WorldState { available: boolean; daytime: number|null; day: number|null; phase: 'day'|'sunset'|'night'|'sunrise'|null; weather: 'clear'|'rain'|'thunder'|null }`.
  - `parseTimeQuery(s: string): number|null` (`'The time is 16853'` → `16853`, з ANSI-кодами й `§` — теж); `parsePredicate(s: string): boolean|null` (`Test passed` / `Test failed`); `phaseOf(daytime: number): Phase` — день 0–11999, захід 12000–13799, ніч 13800–22199, світанок 22200–23999.
  - `class WorldService extends EventEmitter { constructor(deps: { rcon: Rcon; mcStatus: () => McStatus; pollMs?: number /* 30000 */; logger? }); state(): WorldState; startPolling(): void; stopPolling(): void }` — подія `'state'` лише при зміні. Команди: `time query daytime`, `time query day`, `execute if predicate {condition:"minecraft:weather_check",raining:true}`, те саме з `thundering:true`. Гроза → `'thunder'`, інакше дощ → `'rain'`, інакше `'clear'`. RCON-запити йдуть напряму через `rcon.send`, **не** через `McService.command`, тож у консолі панелі не з'являються.
  - Hub: підписка `world` → одразу `state()` + `startPolling()`; остання відписка → `stopPolling()` (як канал `minecraft`).

- [ ] **9.1** Тести: розбір трьох форматів; `phaseOf(11999) === 'day'`, `phaseOf(12000) === 'sunset'`, `phaseOf(16853) === 'night'`, `phaseOf(22200) === 'sunrise'`; з фейковим RCON і `mcStatus: 'running'` → `{ available: true, daytime: 16853, day: 1462, phase: 'night', weather: 'rain' }`; `mcStatus: 'stopped'` → `{ available: false, …null }` і `rcon.send` не викликано (Review Focus 2); RCON кидає три цикли поспіль → `available: false`, `logger.warn` викликано рівно 1 раз; канал `world` через `injectWS` віддає стан одразу.
- [ ] **9.2** FAIL → **9.3** реалізувати → **9.4** PASS. Коміт `feat(server): minecraft world channel`.

### Task 10: Небо й світ у шапці — веб

**Files:** Create: `apps/web/src/components/glass/Sky.tsx`, `apps/web/test/sky.test.tsx`. Modify: `TopBar.tsx`, `McWidget.tsx`, `pages/minecraft/MinecraftPage.tsx` (вікно світу), `components/AppShell.tsx` (підписка `world`).

**Interfaces:**
- Consumes: `useChannel<WorldState>('world')`.
- Produces:
  - `worldLabel(w: WorldState | undefined): string` — `'☾ ніч · дощ · день 1462'`, `'☀ день · ясно · день 12'`, `'◐ захід · гроза · …'`, `'◑ світанок · …'`; `available: false` → `'mc вимкнено'`; `undefined` → `''`.
  - `<Sky world: WorldState; size?: number />` — градієнт неба за фазою, сонце / місяць на дузі (`daytime` 0 → схід, 6000 → зеніт, 12000 → захід; ніч дзеркально), дощ (14 крапель, `rain`), гроза (+`flash` раз на 6–10 с). `available: false` → тьмяне небо з підписом «сервер вимкнено».

- [ ] **10.1** Тести: `worldLabel` для 4 фаз × 3 погоди (вибірково 4 кейси) і `available: false`; `<Sky>` з `weather: 'rain'` має 14 елементів `[data-drop]`, з `'clear'` — 0; при `phase: 'night'` рендериться місяць (`[data-body="moon"]`).
- [ ] **10.2** FAIL → **10.3** реалізувати → **10.4** PASS. Коміт `feat(web): sky and world in top bar`.

### Task 11: Настрій сервера

**Files:** Create: `apps/web/src/lib/mood.ts`, `apps/web/src/components/glass/{PixelSprite.tsx,sprites.ts}`, `apps/web/src/pages/overview/MoodWindow.tsx`, `apps/web/test/mood.test.ts`. Modify: `OverviewPage.tsx`, `TopBar.tsx` (персонаж < 768 px).

**Interfaces:**
- Produces:
  - `type Mood = 'calm'|'sweat'|'sleep'`; `nextMood(prev: Mood, input: { cpuAvg30s: number; tempC: number|null; at: number; tz: string }): Mood` — sweat, якщо `cpuAvg30s >= 70` або `tempC >= 80`; лишається sweat, поки `cpuAvg30s >= 60` (і темп. ≥ 80, якщо через неї); sleep, якщо година за `tz` в [0, 7) і `cpuAvg30s < 50`; інакше calm.
  - `useMood(): { mood: Mood; caption: string }` — ковзне середнє CPU за 30 с зі знімків `metrics`; підписи: `'спокійний'`, `'пітніє: cpu 74%'` (або `'пітніє: 82°C'`), `'спить'`.
  - `sprites.ts`: `SPRITES: Record<Mood, string[]>` (матриці 16×16 з макета: `calm`, `sweat`, `sleep`) + `SPRITE_BLINK` (кадр із закритими очима для `calm`); `SPRITE_PALETTE: Record<string, string>` (`k → var(--bg2)`, `b → var(--s1)`, `l → var(--line)`, `e → var(--tx)`, `m → var(--ac2)`, `g → var(--ok)`, `r → var(--bad)`, `s → var(--info)`, `i → var(--mut)`).
  - `<PixelSprite mood: Mood; scale?: number />` — SVG `shape-rendering="crispEdges"`, `role="img"`, `aria-label` = підпис. Анімації: calm — `bob` + кліпання раз на 4 с; sweat — `shake` + краплі; sleep — три `z` (`zzz`).
  - `MoodWindow`: персонаж (scale 5) і «Настрій: {caption}».

- [ ] **11.1** Тести: `nextMood('calm', { cpuAvg30s: 72, tempC: 40, at: Date.UTC(2026,11,10,12), tz })` → `'sweat'`; `nextMood('sweat', { cpuAvg30s: 65, … })` → `'sweat'`; `… 59` → `'calm'`; `nextMood('calm', { cpuAvg30s: 10, tempC: 35, at: Date.UTC(2026,11,10,23,30) /* 01:30 Київ */ })` → `'sleep'`; `… Date.UTC(2026,11,10,5,0) /* 07:00 Київ */` → `'calm'`; у ніч переходу на літній час `Date.UTC(2026,2,29,1,30)` (04:30 EEST, година 03 пропущена) → `'sleep'`; `tempC: 85` при CPU 10 вночі → `'sweat'` (перегрів важливіший за сон); кожна матриця в `SPRITES` має 16 рядків по 16 символів, лише символи з `SPRITE_PALETTE` або `.`.
- [ ] **11.2** FAIL → **11.3** реалізувати → **11.4** PASS. Коміт `feat(web): server mood sprite`.

### Task 12: Навантаження контейнерів — сервер

**Files:** Create: `apps/server/src/docker/stats.ts`, `apps/server/src/docker/container-history.ts`, тести `apps/server/test/docker/{stats,container-history}.test.ts`. Modify: `packages/shared/src/containers.ts`, `apps/server/src/docker/containers.ts` (`refreshMemory` → `refreshStats`), `apps/server/src/routes/containers.ts`, `apps/server/src/main.ts`.

**Interfaces:**
- Produces:
  - `ContainerSummary` + `cpuPercent: number|null`, `rxBps: number|null`, `txBps: number|null`.
  - `ContainerPoint { at: number; cpu: number|null; memBytes: number|null; rxBps: number|null; txBps: number|null }`; `ContainerSeries { key: string; label: string; points: ContainerPoint[] }`.
  - `cpuPercent(s: DockerStatsLike): number|null` — `(Δcpu_stats.cpu_usage.total_usage / Δsystem_cpu_usage) * online_cpus * 100`, Δ від `precpu_stats`; Δsystem ≤ 0 або немає `precpu` → `null`.
  - `netTotals(s): { rx: number; tx: number } | null` — сума `networks[*].rx_bytes/tx_bytes`; немає `networks` (host-мережа) → `null`. Швидкість = Δ / Δt між двома оновленнями в `ContainerService` (від'ємна Δ — перезапуск контейнера → `null` на цей крок).
  - `containerKey(c: ContainerSummary): string` → `'pokedrop-prod/web'` або ім'я контейнера без проєкту.
  - `class ContainerHistory { constructor(dbPath: string); record(at: number, rows: Array<{ key; label } & Omit<ContainerPoint,'at'>>): void; since(ms: number): ContainerSeries[]; prune(olderThanMs: number): void; close(): void }` — таблиця `container_metrics(at INTEGER, key TEXT, label TEXT, cpu REAL, mem INTEGER, rx REAL, tx REAL, PRIMARY KEY(at, key))` у `metrics.db`.
  - `ContainerService` накопичує знімки (раз на 10 с) і раз на 60 с пише середнє в `ContainerHistory` + `prune(now − 24 год)`; захищені контейнери теж пишуться.
  - `GET /api/containers/history` → `ContainerSeries[]` за 24 год (сесія).

- [ ] **12.1** Тести: `cpuPercent` на фікстурі (`total_usage` 2e9→2.4e9, `system` 1e12→1.012e12, `online_cpus` 6) → `20`; без `precpu_stats.system_cpu_usage` → `null`; `netTotals` з `eth0` + `eth1` → сума; без `networks` → `null`; Δrx від'ємна → `rxBps: null`; хвилинне усереднення 6 знімків CPU 10/20/30/10/20/30 → 20; `prune` прибирає старіше 24 год; маршрут без сесії → 401; `containerKey` для проєктного й одиночного контейнера.
- [ ] **12.2** FAIL → **12.3** реалізувати → **12.4** PASS (старі тести containers зелені). Коміт `feat(server): per-container cpu, network and history`.

### Task 13: Навантаження контейнерів — веб

**Files:** Modify: `pages/containers/ContainersPage.tsx`, `pages/overview/TopContainers.tsx`, `apps/web/test/containers.test.tsx`.

**Interfaces:**
- Consumes: нові поля `ContainerSummary`, `GET /api/containers/history` (Task 12).
- Produces: у рядку контейнера колонки `cpu`, `пам'ять`, `↓ rx`, `↑ tx` (`null` → `—`), спарклайни CPU й пам'яті за 24 год; вікно «хто їсть ресурси»: горизонтальні смуги CPU % (шкала 0–100 % × кількість ядер з `metrics.cpu.cores`) і пам'яті, відсортовані за CPU. `TopContainers` сортує за CPU, при рівності — за пам'яттю.

- [ ] **13.1** Тести: `rxBps: null` → `—`; «хто їсть ресурси» перший рядок — контейнер з найбільшим CPU; спарклайн рендериться з рядів історії за `containerKey`; `TopContainers` сортує за CPU.
- [ ] **13.2** FAIL → **13.3** реалізувати → **13.4** PASS. Коміт `feat(web): container load views`.

### Task 14: SMART — скрипт хоста

**Files:** Create: `deploy/smart/install.sh`, `deploy/smart/strlts-smart.service`, `deploy/smart/strlts-smart.timer`, розділ «SMART» у `deploy/README.md`. Modify: `deploy/compose.yml` (том `/var/lib/strlts-smart:/smart:ro`, env `SMART_PATH`), `.github/workflows/ci.yml` (крок `shellcheck deploy/smart/install.sh`).

**Interfaces:**
- Produces:
  - `strlts-smart.service`: `Type=oneshot`, `ExecStart=/bin/sh -c 'smartctl --json=c -a /dev/nvme0 > /var/lib/strlts-smart/nvme0.json.tmp; rc=$?; [ $((rc & 3)) -eq 0 ] && mv -f /var/lib/strlts-smart/nvme0.json.tmp /var/lib/strlts-smart/nvme0.json'` (біти 0–1 = помилка відкриття / команди; інші біти — прапорці стану, файл усе одно пишеться), `UMask=0022`, `ProtectSystem=strict`, `ReadWritePaths=/var/lib/strlts-smart`, `PrivateNetwork=yes`, `NoNewPrivileges=yes`.
  - `strlts-smart.timer`: `OnBootSec=2min`, `OnUnitActiveSec=1h`, `Persistent=true`, `WantedBy=timers.target`.
  - `install.sh` (з `set -euo pipefail`, вимагає root): `apt-get install -y --no-install-recommends smartmontools`; `systemctl disable --now smartd 2>/dev/null || true`; `install -d -m 0755 /var/lib/strlts-smart`; копія юнітів у `/etc/systemd/system/`, `daemon-reload`, `enable --now strlts-smart.timer`, одразу `systemctl start strlts-smart.service`; друкує `ls -l` і перші 300 символів JSON. `--rollback`: `disable --now` таймер, видаляє юніти й `/var/lib/strlts-smart`, `daemon-reload`; пакет лишає.

- [ ] **14.1** `shellcheck deploy/smart/install.sh` → без зауважень; `systemd-analyze verify deploy/smart/strlts-smart.*` (у CI або WSL; якщо недоступно — пропустити з приміткою в звіті).
- [ ] **14.2** Коміт `feat(deploy): smart timer for nvme`.

### Task 15: SMART — панель + кінець етапу 2

**Files:** Create: `packages/shared/src/smart.ts`, `apps/server/src/disk/smart.ts`, `apps/server/src/routes/disk.ts`, `apps/server/test/disk/smart.test.ts`, `apps/server/test/fixtures/smartctl-nvme.json`, `apps/web/src/pages/overview/SmartRow.tsx`. Modify: `HostWindow.tsx`, `Neofetch.tsx`, `TopBar`/`OverviewPage` за потреби, `apps/server/src/main.ts`.

**Interfaces:**
- Produces:
  - `SmartReport = { configured: false } | { configured: true; readable: false; error: string } | { configured: true; readable: true; stale: boolean; checkedAt: number; model: string; firmware: string; wearPercent: number; powerOnHours: number; temperatureC: number|null; availableSpare: number; spareThreshold: number; mediaErrors: number; criticalWarning: number; unsafeShutdowns: number; writtenBytes: number; health: 'good'|'warn'|'bad' }`.
  - `parseSmart(raw: string, mtimeMs: number, now: number): SmartReport` — поля з `model_name`, `firmware_version`, `nvme_smart_health_information_log.{percentage_used, power_on_hours, temperature, available_spare, available_spare_threshold, media_errors, critical_warning, unsafe_shutdowns, data_units_written}`; `writtenBytes = data_units_written * 512000`; `checkedAt = local_time.time_t * 1000` або `mtimeMs`; `stale = now − checkedAt > 3 год`. Невалідний JSON / немає `nvme_smart_health_information_log` → `{ configured: true, readable: false, error: 'звіт не читається' }`.
  - `healthOf(r): 'good'|'warn'|'bad'` — bad: `criticalWarning !== 0` або `availableSpare <= spareThreshold`; warn: `wearPercent >= 80` або `availableSpare < spareThreshold + 10` або `mediaErrors > 0`; інакше good.
  - `class SmartService { constructor(path: string, opts?: { intervalMs?: number /* 300000 */; now?: () => number }); start(): void; stop(): void; report(): SmartReport }` — файла немає (`ENOENT`) → `{ configured: false }`.
  - `GET /api/disk/smart` → `SmartReport` (сесія).
  - `SmartRow` (у `HostWindow` і рядок `nvme` у `Neofetch`): `знос 3% · 4 120 год · 34°C` (температура живцем з hwmon не потрібна — береться зі звіту), крапка стану; `stale` → «звіт застарів, перевір: systemctl status strlts-smart.timer»; `configured: false` → «SMART не налаштовано: sudo bash ~/server-dashboard/deploy/smart/install.sh»; `readable: false` → «звіт не читається».

- [ ] **15.1** Тести (фікстура — реальна структура `smartctl 7.4 --json=c -a` для NVMe, значення: `percentage_used 3`, `power_on_hours 4120`, `temperature 34`, `available_spare 100`, `available_spare_threshold 10`, `data_units_written 20000000`): `writtenBytes === 10_240_000_000_000`, `health 'good'`; `percentage_used 85` → `'warn'`; `critical_warning 4` → `'bad'`; `available_spare 10` → `'bad'`; файл 4 год тому → `stale: true`; обрізаний JSON → `readable: false` (Review Focus 5); `ENOENT` → `{ configured: false }`; маршрут без сесії → 401.
- [ ] **15.2** FAIL → **15.3** реалізувати → **15.4** PASS. Коміт `feat: nvme smart report`.
- [ ] **15.5** **Етап 2 — розгортання (після «так» власника):** PR, CI, merge, `deploy/deploy.sh` на сервері. Перевірка Claude: світ у барі збігається з `docker exec minecraft-minecraft-1 rcon-cli "time query day"`; CPU контейнера Minecraft у панелі в межах ±5 п.п. від `docker stats --no-stream`; вікно SMART показує «не налаштовано».
- [ ] **15.6** **[власник, sudo]** `ssh -t maksym@192.168.0.222 "sudo bash ~/server-dashboard/deploy/smart/install.sh"`. Перевірка: `ls -l /var/lib/strlts-smart/nvme0.json` (0644, root), панель показує знос / години / температуру, вони збігаються з `sudo smartctl -a /dev/nvme0`. Відкат: `sudo bash ~/server-dashboard/deploy/smart/install.sh --rollback`.

---

## Етап 3. Історія Minecraft

### Task 16: Спільні схеми історії

**Files:** Create: `packages/shared/src/history.ts`, `packages/shared/test/history.test.ts`.

**Interfaces:**
- Produces (zod + типи):
  - `HistoryRange = 'week'|'month'|'all'` (тиждень і місяць — ковзні 7 / 30 днів до зараз).
  - `PlayerTotal { player: string; seconds: number; sessions: number; lastSeen: number }`
  - `ActivityDay { day: string /* YYYY-MM-DD за Києвом */; seconds: number }`
  - `TpsPoint { at: number; tps: number; mspt: number; worstDim: string; worstTps: number }`
  - `HistoryEventKind = 'join'|'leave'|'advancement'|'lag'|'server_start'|'server_stop'|'restart'`; `HistoryEvent { id: number; at: number; kind: HistoryEventKind; player: string|null; text: string|null }`
  - `ChatMessage { id: number; at: number; player: string; text: string }`
  - `PlayerDetail { player: string; firstSeen: number; lastSeen: number; totalSeconds: number; sessions: Array<{ start: number; end: number|null }>; advancements: Array<{ at: number; title: string; type: 'advancement'|'goal'|'challenge' }> }`
  - `RestartOutcome = 'ok'|'skipped_stopped'|'cancelled_save'|'cancelled_manual'|'failed_timeout'`; `RestartResult { at: number; outcome: RestartOutcome; durationSec: number|null }`

- [ ] **16.1** Тести: кожна схема парсить приклад; `HistoryRange` відкидає `'year'`. FAIL → реалізувати → PASS. Коміт `feat(shared): history schemas`.

### Task 17: Розбір рядків журналу

**Files:** Create: `apps/server/src/history/parse.ts`, `apps/server/test/history/parse.test.ts`.

**Interfaces:**
- Produces:
  - `type LogEvent = { kind: 'join'|'leave'; at: number; player: string } | { kind: 'chat'; at: number; player: string; text: string } | { kind: 'advancement'; at: number; player: string; title: string; type: 'advancement'|'goal'|'challenge' } | { kind: 'lag'; at: number; behindMs: number; ticks: number } | { kind: 'server_start'|'server_stop'; at: number }`.
  - `parseLogTime(stamp: string, tz: string): number|null` — `10Dec2026 11:13:39.136`, місяці англійською (`Jan…Dec`).
  - `parseLogLine(line: string, tz: string): LogEvent | null` — лише рядки з `[Server thread/…]`; логери: `net.minecraft.server.MinecraftServer/` для join / leave / chat / advancement / lag / `Stopping server`; `net.minecraft.server.dedicated.DedicatedServer/` для `Starting minecraft server version` (= `server_start`). Нік `[A-Za-z0-9_]{1,16}`. Чат: `(?:\[Not Secure\] )?<nick> текст`. Досягнення: `has (made the advancement|reached the goal|completed the challenge) \[(.+)\]$` → `advancement|goal|challenge`. Лаг: `Running (\d+)ms or (\d+) ticks behind`.

- [ ] **17.1** Тести на дослівних рядках зі спеки §3 і зразках: `[10Dec2026 11:13:39.136] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: ded_control joined the game` → `{ kind:'join', at: Date.UTC(2026,11,10,11,13,39,136), player:'ded_control' }`; `… left the game` → leave; `…]: <ded_control> discord?` → chat; `…]: [Not Secure] <kiki> привіт, як справи?` → chat з кирилицею; `…]: ded_control has made the advancement [One Recipe (+2) To Rule Them All]` → title з дужками; `… has completed the challenge [Resource Goes BRRRRRR!!!]` → `type:'challenge'`; `[10Dec2026 11:14:15.168] [Server thread/WARN] [net.minecraft.server.MinecraftServer/]: Can't keep up! Is the server overloaded? Running 20343ms or 406 ticks behind` → `{ behindMs: 20343, ticks: 406 }`; `… DedicatedServer/]: Starting minecraft server version 1.21.1` → `server_start`; `… MinecraftServer/]: Stopping server` → `server_stop`; `…]: Stopping the server` → `null`; `[KubeJS Server/]` рядок → `null`; `…]: [ded_control: Set own game mode to Creative Mode]` → `null`; сміття → `null`.
- [ ] **17.2** FAIL → **17.3** реалізувати → **17.4** PASS. Коміт `feat(server): minecraft log line parser`.

### Task 18: Сховище історії

**Files:** Create: `apps/server/src/history/store.ts`, `apps/server/test/history/store.test.ts`.

**Interfaces:**
- Consumes: `LogEvent` (Task 17), схеми Task 16, `dayKey` / `zonedToUtc` (Task 5).
- Produces: `class HistoryStore { constructor(dbPath: string, tz: string, serverRunning: () => boolean)` (`serverRunning` — для довжини відкритих сесій; у `main.ts` = `() => minecraft.state().status === 'running'`)
  - `insert(ev: LogEvent): boolean` — `false`, якщо подія вже є (унікальний індекс `(at, kind, player, text)`); при `true` оновлює сесії: join відкриває сесію (якщо в гравця вже відкрита — закриває її моментом цього join), leave закриває останню відкриту сесію гравця, `server_start` і `server_stop` закривають усі відкриті сесії своїм часом. Оновлює `last_event_at`.
  - `recordTps(p: TpsPoint): void`; `pruneTps(olderThanMs: number): void`
  - `recordRestart(r: RestartResult): void` (подія `kind:'restart'`, `text` = `outcome` + тривалість)
  - `getIngest(): { inode: number; offset: number } | null`; `setIngest(s): void`; `isBackfilled(): boolean`; `markBackfilled(): void`
  - `getSchedule(): ScheduleSettings` (дефолт `{ enabled: true, time: '05:00' }`); `setSchedule(s: ScheduleSettings): void` — таблиця `settings(key TEXT PRIMARY KEY, value TEXT)` (тип `ScheduleSettings` — Task 23, у Task 18 оголосити його в `packages/shared/src/schedule.ts` як `{ enabled: boolean; time: string }` з regex `^([01]\d|2[0-3]):[0-5]\d$`).
  - Запити: `playerTotals(range: HistoryRange, now: number): PlayerTotal[]` (сесії, обрізані межами діапазону; відкрита сесія триває до `min(now, last_event_at)`, якщо сервер не працює — до `last_event_at`; сортування за `seconds` спадно); `activity(now: number): ActivityDay[]` (сесії розрізаються на межах діб за `tz`, від першого дня з даними до сьогодні включно, дні без гри — з `seconds: 0`); `tps(sinceMs: number): TpsPoint[]`; `events(beforeMs: number|null, limit: number): HistoryEvent[]` (нові спершу, без chat); `chat(q: { text?: string; player?: string; day?: string; beforeMs?: number|null; limit: number }): ChatMessage[]` (пошук `LIKE` без урахування регістру, екранування `%`/`_`); `player(nick: string, now: number): PlayerDetail | null` (сесій — останні 50, досягнення — усі).
  - `close(): void` }

- [ ] **18.1** Тести (`':memory:'`): той самий join двічі → другий `insert` повертає `false`, сесій одна; join 10:00 + leave 11:30 → `playerTotals('all')` = 5400 с; join без leave + `server_stop` о 12:00 → сесія закрита о 12:00; сесія 23:30–00:30 за Києвом → `activity` має два дні по 1800 с; `chat({ text: 'ДІД' })` знаходить `дід, де ферма?`; `chat({ text: '50%' })` не матчить усе підряд; `events(null, 2)` повертає 2 найновіші без чату; `getSchedule()` на порожній базі → `{ enabled: true, time: '05:00' }`; `pruneTps` прибирає старіше 30 днів.
- [ ] **18.2** FAIL → **18.3** реалізувати → **18.4** PASS. Коміт `feat(server): minecraft history store`.

### Task 19: Збір журналів (бекфіл і стеження)

**Files:** Create: `apps/server/src/history/ingest.ts`, `apps/server/test/history/ingest.test.ts`. Modify: `apps/server/src/main.ts`.

**Interfaces:**
- Consumes: `parseLogLine` (17), `HistoryStore` (18).
- Produces: `class LogIngestor { constructor(deps: { dir: string; store: HistoryStore; tz: string; pollMs?: number /* 5000 */; logger? }); backfill(): Promise<{ files: number; events: number }>; start(): Promise<void>; stop(): void }`
  - `backfill()`: якщо `store.isBackfilled()` — нічого. Інакше файли `^\d{4}-\d{2}-\d{2}-\d+\.log\.gz$` (без `debug`), сортування за датою, потім номером; потоково `zlib.createGunzip` + `readline`; далі `latest.log` з 0; `setIngest({ inode, offset: розмір прочитаного до останнього '\n' })`; `markBackfilled()`.
  - `start()`: `backfill()`, потім опитування `latest.log` кожні `pollMs`: якщо `inode` змінився або `size < offset` — ротація: перечитати найновіший `.gz` повністю (дублікати відсіє `insert`), далі новий `latest.log` з 0. Інакше дочитати від `offset` до останнього повного рядка. Неповний останній рядок не споживається. Файла немає → тихо чекати (один `debug`).
  - У `main.ts` запуск після старту сервера (не блокує `listen`); бекфіл 50 файлів логувати `info` з кількістю подій.

- [ ] **19.1** Тести (тимчасовий каталог): два `.gz` + `latest.log` → події з усіх трьох у хронологічному порядку, повторний `backfill()` нічого не додає; дописали в `latest.log` рядок без `\n` → не прочитано, дописали `\n` → прочитано; **ротація** (Review Focus 1): у `latest.log` 3 рядки, прочитано 2, далі файл перейменовано в `2026-12-11-1.log.gz` (стиснутий, з усіма 3 рядками), новий `latest.log` з 1 рядком → у сховищі рівно 4 події, жодного дубля; `debug-1.log.gz` ігнорується.
- [ ] **19.2** FAIL → **19.3** реалізувати → **19.4** PASS. Коміт `feat(server): minecraft log ingestion`.

### Task 20: Хвилинні заміри TPS

**Files:** Create: `apps/server/src/minecraft/tps.ts`, `apps/server/test/minecraft/tps.test.ts`. Modify: `apps/server/src/main.ts`.

**Interfaces:**
- Produces:
  - `parseTpsAll(s: string): Array<{ dim: string; tps: number; mspt: number }>` — рядки `Name: 20.000 TPS (1.894 ms/tick)`, назва може містити `:` і пробіли (`undergarden:undergarden`, `Mining Dimension`), ANSI-коди прибираються.
  - `class TpsSampler { constructor(deps: { rcon: Rcon; mcStatus: () => McStatus; store: Pick<HistoryStore,'recordTps'|'pruneTps'>; intervalMs?: number /* 60000 */; now?: () => number; logger? }); start(): void; stop(): void }` — лише коли `running`; точка `{ tps, mspt }` = Overworld, `worstDim` / `worstTps` = вимір з найменшим TPS; `pruneTps(now − 30 днів)` раз на годину. Помилки RCON — `warn` лише при переході «працювало → не працює».

- [ ] **20.1** Тести: дослівний вивід зі спеки (Overworld, Glacio, `undergarden:undergarden`, `Mining Dimension`, `iceandfire:dread_land` з ANSI `\x1b[0m`) → 5 записів, `undergarden:undergarden` збережено цілком; найгірший вибирається правильно; `mcStatus: 'stopped'` → `rcon.send` не викликано (Review Focus 2); 3 невдачі поспіль → 1 `warn`.
- [ ] **20.2** FAIL → **20.3** реалізувати → **20.4** PASS. Коміт `feat(server): tps sampling`.

### Task 21: API історії

**Files:** Create: `apps/server/src/routes/history.ts`, `apps/server/test/history/routes.test.ts`. Modify: `apps/server/src/app.ts` (`AppDeps.history?: HistoryStore`).

**Interfaces:**
- Produces (усі за сесією, відповіді — схеми Task 16):
  - `GET /api/history/players?range=week|month|all` → `PlayerTotal[]` (невідомий range → 400)
  - `GET /api/history/activity` → `ActivityDay[]`
  - `GET /api/history/tps?hours=24` → `TpsPoint[]` (`hours` 1–720, дефолт 24)
  - `GET /api/history/events?before=<ms>&limit=50` → `HistoryEvent[]` (`limit` 1–200)
  - `GET /api/history/chat?q=&player=&day=YYYY-MM-DD&before=&limit=50` → `ChatMessage[]`
  - `GET /api/history/players/:nick` → `PlayerDetail` | 404 `{ error:'not_found', message:'Такого гравця в історії немає' }`; невалідний нік → 400 з повідомленням v1.

- [ ] **21.1** Тести: без сесії → 401 на кожен маршрут; `range=year` → 400; `limit=500` → 400; `players/Ol%20eh` → 400; невідомий нік → 404 з текстом вище; `day=2026-13-01` → 400.
- [ ] **21.2** FAIL → **21.3** реалізувати → **21.4** PASS. Коміт `feat(server): history api`.

### Task 22: Вкладка «Історія» + кінець етапу 3

**Files:** Create: `apps/web/src/pages/history/{HistoryPage,PlayerHours,ActivityGrid,TpsChart,EventFeed,ChatLog,PlayerCard}.tsx`, `apps/web/test/history.test.tsx`. Modify: `App.tsx` (замість заглушки), `apps/web/src/lib/format.ts` (`formatDuration(sec)` → `'14 г 20 хв'`, `'45 хв'`, `'0 хв'`).

**Interfaces:**
- Consumes: API Task 21 через TanStack Query.
- Produces (розкладка ≥ 1024 px: ліворуч 8/12 — ActivityGrid, TpsChart, EventFeed; праворуч 4/12 — PlayerHours, ChatLog):
  - `PlayerHours`: перемикач `тиждень / місяць / увесь час` (`Segmented`), рядок: нік (клік → `PlayerCard`), смуга пропорційно до лідера (сегментована, як на макеті C), `formatDuration`.
  - `ActivityGrid`: колонки — тижні (пн–нд), рядки — дні; яскравість = `seconds / max` у 5 рівнях; підказка `10 гру: 3 г 20 хв`; клік по дню ставить `selectedDay` (фільтрує ChatLog і EventFeed), повторний клік знімає.
  - `TpsChart`: Recharts лінія `tps` Overworld за 24 год (`stroke: var(--c2)`), червоні точки лагів з `events` типу `lag`, під графіком 3 найгірші моменти: `17:11 лаг 9 с`.
  - `EventFeed`: іконка за типом, `HH:MM` за Києвом, текст українською (`Tenomareen зайшов у гру`, `вийшов`, `ded_control — [Machine Speedup]`, `лаг 9 с`, `сервер запущено`, `сервер зупинено`, `нічний перезапуск: готово за 3 хв` / `скасовано: світ не зберігся` / `пропущено: сервер вимкнений`), кнопка «ще» (`before` = найстаріша).
  - `ChatLog`: поле «пошук у чаті», фільтр гравця (select з `PlayerTotal`), повідомлення як текст (не HTML), «ще».
  - `PlayerCard` (діалог): перший і останній вхід, загальний час, останні сесії, досягнення.

- [ ] **22.1** Тести: `formatDuration(51600)` → `'14 г 20 хв'`; клік по дню в `ActivityGrid` додає `day=` у запит чату; `ChatLog` рендерить `<b>x</b>` як текст; `EventFeed` для `restart` з `outcome cancelled_save` показує «скасовано: світ не зберігся»; «ще» шле `before` найстарішої події.
- [ ] **22.2** FAIL → **22.3** реалізувати → **22.4** PASS. Коміт `feat(web): minecraft history tab`.
- [ ] **22.5** **Етап 3 — розгортання (після «так» власника):** PR, CI, merge, `deploy/deploy.sh`. Перевірка Claude: у лозі панелі бекфіл завершився з кількістю подій; кількість входів у базі = `zcat ~/minecraft-culture/allthemods/logs/20*.log.gz | grep -c "joined the game"` + те саме для `latest.log` (рахувати лише рядки `Server thread`); через 5 хв після входу гравця подія є в стрічці; через годину в TPS 60 точок.

---

## Етап 4. Перезапуск за розкладом

### Task 23: Розклад — сервер

**Files:** Create: `apps/server/src/minecraft/schedule.ts`, `apps/server/src/routes/schedule.ts`, `apps/server/test/minecraft/schedule.test.ts`. Modify: `packages/shared/src/schedule.ts`, `apps/server/src/app.ts`, `apps/server/src/main.ts`.

**Interfaces:**
- Consumes: `HistoryStore.getSchedule/setSchedule/recordRestart` (18), `McService.state()/restart()/on('state')` (v1), `Rcon`, `zonedParts`/`zonedToUtc` (5).
- Produces:
  - shared: `ScheduleSettings { enabled: boolean; time: string }`; `SchedulePhase = 'idle'|'countdown'|'saving'|'restarting'|'waiting'`; `ScheduleState { settings: ScheduleSettings; nextRunAt: number|null; phase: SchedulePhase; lastResult: RestartResult|null }`.
  - `nextRunAt(time: string, now: number, tz: string): number` — найближчий момент `time` за `tz` строго пізніше `now + 5 хв` (щоб відлік встиг початися), через `zonedToUtc`.
  - `class RestartScheduler { constructor(deps: { store: Pick<HistoryStore,'getSchedule'|'setSchedule'|'recordRestart'>; mc: Pick<McService,'state'|'restart'|'on'|'off'>; rcon: Rcon; tz: string; now?: () => number; logger? }); start(): void; stop(): void; state(): ScheduleState; update(s: ScheduleSettings): ScheduleState }`
  - Послідовність від `T = nextRunAt`, тексти дослівно:
    1. `T−5 хв`: `mc.state().status !== 'running'` → `recordRestart({ outcome: 'skipped_stopped' })`, перепланувати. Інакше `say Перезапуск сервера через 5 хвилин`.
    2. `T−1 хв`: `say Перезапуск сервера через 1 хвилину`.
    3. `T−10 с`: `say Перезапуск через 10 секунд, зберігаю світ`.
    4. `T`: фаза `saving`, `rcon.send('save-all flush')` з таймаутом 60 с. Успіх = відповідь містить `Saved the game` (звірити на сервері, крок 23.5). Невдача / таймаут → `say Перезапуск скасовано`, `outcome: 'cancelled_save'`, `mc.restart()` **не** викликати.
    5. Фаза `restarting`: `await mc.restart()`; далі `waiting`: чекати `mc.state().status === 'running'` (подія `state`) до 15 хв → `outcome: 'ok', durationSec` від T, інакше `'failed_timeout'`.
  - Кожен `recordRestart` має `at = T` і `durationSec` (`null` для всіх, крім `ok`).
  - Невдалий `say` на кроках 1–3 не зупиняє відлік. Під час `countdown` перехід `mc` зі `running` в інший стан → `outcome: 'cancelled_manual'`, без `say`. Під час `restarting` / `waiting` власні зміни стану не скасовують.
  - `start()` лише планує наступний `T`; пропущені запуски не наздоганяються. `update()` валідує схему, зберігає, перепланує (під час відліку — скасовує поточний як `cancelled_manual`). `enabled: false` → `nextRunAt: null`.
  - Routes (сесія + Origin для PUT): `GET /api/minecraft/schedule` → `ScheduleState`; `PUT /api/minecraft/schedule` (`ScheduleSettings`) → `ScheduleState` | 400 `{ error:'bad_request', message:'Час має бути у форматі ГГ:ХХ' }`.

- [ ] **23.1** Тести (`vi.useFakeTimers`, `now` інжектований):
  - `nextRunAt('05:00', Date.UTC(2026,11,10,15,0), 'Europe/Kyiv')` → `Date.UTC(2026,11,11,3,0)`; о `Date.UTC(2026,11,11,2,57)` (04:57 Київ, менше 5 хв) → наступного дня; `nextRunAt('03:30', …28 березня…)` через перехід → `Date.UTC(2026,2,29,1,30)`; у ніч 25 жовтня `05:00` → рівно один момент `Date.UTC(2026,9,25,3,0)`.
  - Повна послідовність при `running`: `rcon.send` викликано з трьома `say` дослівно, потім `save-all flush`; далі `mc.restart` 1 раз; після емуляції `state: running` через 3 хв → `recordRestart({ outcome:'ok', durationSec: 180 })`.
  - `save-all flush` кидає / таймаут 60 с → `say Перезапуск скасовано`, `mc.restart` не викликано, `outcome:'cancelled_save'`.
  - `say` на T−5 кидає → відлік триває, на T `save-all flush` надіслано.
  - на T−5 `status: 'stopped'` → `skipped_stopped`, жодного `rcon.send`.
  - на T−3 хв `mc` переходить у `stopped` → `cancelled_manual`, `save-all` не надіслано.
  - не піднявся за 15 хв → `failed_timeout`.
  - **рестарт панелі посеред відліку** (Review Focus 4): новий `RestartScheduler` з `now` = 04:57 Київ → `nextRunAt` = завтра 05:00, `mc.restart` не викликано.
  - `PUT` з `time: '25:00'` → 400 з текстом вище; без Origin → 403.
- [ ] **23.2** FAIL → **23.3** реалізувати → **23.4** PASS. Коміт `feat(server): scheduled minecraft restart`.
- [ ] **23.5** На сервері (Claude; це звичайне збереження світу, нічого не змінює в налаштуваннях): `docker exec minecraft-minecraft-1 rcon-cli "save-all flush"`. Якщо відповідь не містить `Saved the game`, підлаштувати перевірку успіху під фактичний текст і додати його в тест окремим комітом.

### Task 24: Розклад — веб + кінець етапу 4

**Files:** Create: `apps/web/src/pages/minecraft/ScheduleWindow.tsx`, `apps/web/src/pages/overview/ScheduleWidget.tsx`, `apps/web/test/schedule.test.tsx`. Modify: `MinecraftPage.tsx`, `OverviewPage.tsx`.

**Interfaces:**
- Consumes: `GET/PUT /api/minecraft/schedule` (23), `useNow` (5).
- Produces:
  - `formatCountdown(ms: number): string` → `'11:35:12'`; `formatIn(ms): string` → `'через 11 год 35 хв'`.
  - `ScheduleWindow` (Minecraft): перемикач «перезапуск щодня», поле часу (`type="time"`, крок 60 с), підпис «за Києвом», «наступний: через 11 год 35 хв», остання подія (текст як у `EventFeed`), фаза під час відліку («попереджаю гравців…», «зберігаю світ…», «перезапускаю…», «чекаю, поки підніметься…»). Збереження після зміни — `PUT`, помилка під полем.
  - `ScheduleWidget` (Огляд): великий відлік `formatCountdown` до `nextRunAt`, рядки `04:55 «через 5 хв»`, `04:59 «через 1 хв»`, `05:00 save-all → стоп → старт` (час рахується від налаштування); `enabled: false` → «вимкнено».
  - Оновлення стану: `refetchInterval: 30_000`, а під час фази ≠ `idle` — `5_000`.

- [ ] **24.1** Тести: `formatCountdown(41_712_000)` → `'11:35:12'`; вимкнення перемикача шле `PUT { enabled: false, time: '05:00' }`; 400 з сервера показує текст під полем; `ScheduleWidget` з `time: '04:30'` показує `04:25 «через 5 хв»`.
- [ ] **24.2** FAIL → **24.3** реалізувати → **24.4** PASS. Коміт `feat(web): restart schedule ui`.
- [ ] **24.5** **Етап 4 — розгортання (після «так» власника):** PR, CI, merge, `deploy/deploy.sh`. Перевірка: власник ставить у панелі час на найближчі 7–8 хв (при онлайн-гравці або сам у грі) і бачить три попередження в чаті, збереження, перезапуск і запис «готово за N хв» у стрічці історії; потім повертає `05:00`. Наступного ранку Claude перевіряє в історії подію нічного перезапуску.

### Task 25: Приймання й документи

- [ ] **25.1** Пройти «успіх» зі спеки: усі 6 тем на ПК і iPhone; `prefers-reduced-motion`; світ = `time query`; контейнери ≈ `docker stats`; SMART = `sudo smartctl -a` (власник); історія сходиться з `zgrep -c`; нічний перезапуск видно в історії.
- [ ] **25.2** Безпека: `curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:2375/containers/create` → `403`; усі `/api/*` без сесії → 401; `git grep -nE 'RCON_PASSWORD=.+|DASHBOARD_PASSWORD_HASH=.+|SESSION_SECRET=.+'` — лише порожні значення в `*.example`.
- [ ] **25.3** Оновити `deploy/README.md` (SMART, розклад, нові змінні) і в server-shell — `docs/server-audit-2026-12-09.md` розділ «Панель v2» (що додано, том `/smart`, юніти SMART і їх відкат). Коміт `docs: v2 deploy notes`, PR — після «так» власника.
