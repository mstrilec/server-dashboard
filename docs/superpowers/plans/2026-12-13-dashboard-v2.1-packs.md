# Панель v2.1 (збірки, Тамагочі, англійська, контейнери) — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Додати до панелі статистику всіх збірок Minecraft, картку «Тамагочі», підписи й виправлення контейнерів і перевести інтерфейс англійською.

**Architecture:**
- `PacksService` на сервері читає змонтовану тільки для читання папку `~/minecraft-culture` (`/packs`): файли статистики гравців, досягнення, `usercache.json`, імена логів, моди, розмір світу. Результат тримає в пам'яті й віддає трьома маршрутами `/api/packs*`.
- Веб отримує підвкладку Minecraft → Packs.
- Решта змін — у наявних компонентах (`MoodWindow`, `TopContainers`, `LoadWindow`, `ContainersPage`) і текстах.

**Tech Stack:** pnpm 10 monorepo, Node 24, TypeScript, Fastify 5, zod, React 19, Vite, Tailwind 4, TanStack Query, Vitest.

**Spec:** `M:\projects\server-shell\docs\superpowers\specs\2026-12-13-dashboard-v2.1-packs-design.md` (у Task 1 копіюється в репо як `docs/superpowers/specs/2026-12-13-dashboard-v2.1-packs-design.md`). Макети: `M:\projects\server-shell\.superpowers\brainstorm\681-1797125285\content\mood-card.html` (варіант B) і `packs-layout.html` (варіант A + all packs з B).

**Де працюємо:** репозиторій `M:\projects\server-dashboard`, нова гілка `feat/v2.1-packs` від `main` (`2ed2d44`), основний checkout.

## Global Constraints

- Репозиторій публічний. Ніяких секретів. У тестах і фікстурах ніки лише `ded_control`, `Steve_01`, `Steve_02`, `Alex`; назви збірок лише вигадані (`pack-alpha`, `pack-beta`, `pack-gamma`); UUID вигадані.
- Усі нові `/api` маршрути під сесією (глобальний хук уже це робить — не додавати їх у публічний allowlist).
- Панель нічого не пише в `/packs` і `/mc`. Читання тільки через `node:fs`, без запуску зовнішніх програм.
- Ідентифікатор збірки з запиту ніколи не стає частиною шляху напряму: дозволені лише ідентифікатори зі списку останнього сканування.
- Повідомлення гравцям у чаті Minecraft (`say …` у `minecraft/schedule.ts` і в сервісі Minecraft при зупинці) лишаються українськими дослівно. `deploy/README.md` і коментарі в `deploy/*` лишаються українськими.
- Усе інше, що бачить користувач панелі, плюс повідомлення помилок API, конфігурації, CLI й лог-повідомлення сервера — англійською. Заголовки вікон у нижньому регістрі в нинішньому стилі (`~/containers · by cpu`).
- Дати й час: локаль `en-GB`, 24 години, київський час (`Sun 13 Dec 03:21`). `<html lang="en">`.
- Кожен коміт проходить `pnpm exec prettier --check .`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- Коміти закінчуються рядком `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push, PR, злиття, деплой — тільки після «так» власника.
- `prefers-reduced-motion`: нові анімації (пульс, похитування) вимикаються так само, як наявні в `apps/web/src/styles/motion.css`.

## Review Focus

1. **Пошкоджений або напівзаписаний JSON статистики** (Minecraft переписує файл саме під час читання) → цей гравець пропускається з одним попередженням, решта збірки й панель працюють. Тест у Task 5.
2. **Ідентифікатор збірки `../`, `%2e%2e`, `all`, невідомий** → 404 (або вигляд all packs для `all`), жодного читання поза `/packs`. Тест у Task 6.
3. **Один гравець у кількох збірках з різним регістром ніка або різними UUID** → один рядок у залі слави. Тест у Task 5.
4. **Довгі назви контейнерів і широкі числа в «~/containers» Огляду** → назва обрізається трикрапкою, але не зникає. Тест у Task 4 і перевірка в браузері.
5. **SMART не налаштований, історія метрик порожня, температури немає** → Тамагочі показує «—» і порожню смужку, без падіння. Тест у Task 8.

---

### Task 1: Гілка й специфікація в репо (виконує контролер)

- [ ] `git checkout -b feat/v2.1-packs` від оновленого `main`.
- [ ] Скопіювати специфікацію в `docs/superpowers/specs/2026-12-13-dashboard-v2.1-packs-design.md`, а цей план — у `docs/superpowers/plans/2026-12-13-dashboard-v2.1-packs.md`.
- [ ] `pnpm exec prettier --write` для обох файлів, коміт `docs: v2.1 spec and plan`.

### Task 2: Англійська — оболонка, Огляд, Контейнери, Журнали, Вхід

**Files:**
- Modify: `apps/web/index.html` (`lang="en"`); `apps/web/src/components/**` (shell, Toast, ConfirmDialog, ErrorNotice, RouteErrorBoundary, Console); `apps/web/src/pages/overview/**`; `apps/web/src/pages/containers/**`; `apps/web/src/pages/logs/**`; `apps/web/src/pages/Login*.tsx`; `apps/web/src/lib/{format,time,containers,smart,mood,system,theme,api}.ts`
- Test: відповідні файли в `apps/web/test/` (AppShell, Login, RouteErrorBoundary, ThemePalette, containers, overview, glass, format, time, mood, mood-window, sky, ws)

**Interfaces:**
- Produces: `formatDateTime(at, tz)` → `Sun 13 Dec 03:21`; `formatClock(at, tz)` → `03:21`; `formatBarClock` → `Sun, 13 Dec 03:21`; `formatUptime(sec)` → `3 d 11 h` / `11 h 20 min` / `5 min`; `formatDuration(sec)` → `2 h 05 min`; `moodCaption` → `sleeping` | `calm` | `sweating: cpu 82%` | `sweating: 84°C`; `smartSummary` → `wear 3% · 4 120 h · 34°C`. `plural()` видаляється, якщо після перекладу не має користувачів.

- [ ] **Step 1:** Оновити тести цих файлів під англійські тексти (очікування з цього блоку Interfaces дослівно; інші тексти — короткі англійські відповідники нинішніх, у тому ж регістрі). Run: `pnpm test` → FAIL на змінених очікуваннях.
- [ ] **Step 2:** Перекласти тексти. Усі `toLocale*String('uk-UA', …)` / `Intl.DateTimeFormat('uk…')` → `'en-GB'` з `hourCycle: 'h23'`; `localeCompare(…, 'uk')` → `'en'`. Назви тем не змінюються. Пункти навігації: `Overview`, `Minecraft`, `Containers`, `Logs`, `History`, `Themes`, `Log out`.
- [ ] **Step 3:** `pnpm test` → PASS; `grep -rlP '[\x{0400}-\x{04FF}]'` (з `LC_ALL=C.UTF-8`) по зміненим файлам → порожньо.
- [ ] **Step 4:** Коміт `feat(web): english ui (shell, overview, containers, logs, login)`.

### Task 3: Англійська — Minecraft, Історія, розклад, сервер

**Files:**
- Modify: `apps/web/src/pages/{minecraft,history}/**`, `apps/web/src/lib/{history,schedule,world}.ts`; `apps/server/src/**` (повідомлення помилок API в `app.ts`, `auth/*`, `docker/containers.ts`, `minecraft/commands.ts`, `disk/smart.ts`, `config.ts`, `cli/hash-password.ts`, лог-повідомлення); `packages/shared/src/**` (тексти, якщо є, напр. `DOCKER_UNAVAILABLE_MESSAGE`)
- Test: `apps/web/test/{minecraft,history,schedule}.test.tsx`, `apps/server/test/**` де перевіряються тексти

**Interfaces:**
- Consumes: формати з Task 2.
- Produces: `restartLabel(outcome)` → `ok` / `skipped: server was stopped` / `cancelled: save failed` / `cancelled manually` / `did not come back in 15 min`; `formatCountdown`, `formatIn(min)` → `in 5 min`.

- [ ] **Step 1:** Тест, що фіксує українські чат-повідомлення: у `apps/server/test/minecraft/schedule.test.ts` перевірити дослівно `say Перезапуск сервера через 5 хвилин`, `say Перезапуск сервера через 1 хвилину`, `say Перезапуск через 10 секунд, зберігаю світ`, `say Перезапуск скасовано` (якщо такий тест уже є — лишити без змін). Те саме для повідомлення при зупинці в сервісі Minecraft (`Сервер зупиняється…` — як є в коді зараз).
- [ ] **Step 2:** Оновити решту тестів під англійські тексти. Run: `pnpm test` → FAIL.
- [ ] **Step 3:** Перекласти. Пошук у чаті історії лишається нечутливим до регістру для кирилиці (`toLocaleLowerCase('uk-UA')` у `history/store.ts` не чіпати).
- [ ] **Step 4:** `pnpm test` → PASS. Кирилиця лишається лише в: `say`-рядках, `history/store.ts` (локаль пошуку), тестових даних чату, `deploy/**`, `docs/**`. Перевірити grep-ом.
- [ ] **Step 5:** Коміт `feat: english ui and server messages (minecraft chat stays ukrainian)`.

### Task 4: Контейнери — назви в Огляді й підписи стовпців

**Files:**
- Modify: `apps/web/src/pages/overview/TopContainers.tsx`, `apps/web/src/pages/containers/LoadWindow.tsx`, `apps/web/src/pages/containers/ContainersPage.tsx`
- Test: `apps/web/test/overview.test.tsx`, `apps/web/test/containers.test.tsx`

- [ ] **Step 1: Тести.**
  - `TopContainers`: є рядок заголовків `container`, `cpu`, `ram` (`<thead>` з `<th scope="col">`); клітинка назви має клас `w-full` (стовпець забирає вільне місце) і `truncate`, повна назва в `title`.
  - `LoadWindow`: заголовки `container`, `cpu`, `ram`.
  - `Group` на вкладці Containers: рядок заголовків `status`, `cpu`, `ram`, `net ↓`, `net ↑` з класом `hidden md:grid` і тим самим `grid-cols-[…]`, що в `ContainerRow`; на вузькому екрані значення cpu/ram/мережі мають видимі короткі мітки (`cpu 23.3%`, `ram 11 GB`), які ховаються від `md`.
  - Run → FAIL.
- [ ] **Step 2: Реалізація.** Причина зникнення: `max-w-0` без ширини. Клітинка назви: `w-full max-w-0 truncate`. Шаблон стовпців у `ContainerRow` винести в константу й використати і в рядку, і в заголовку.
- [ ] **Step 3:** `pnpm test` → PASS.
- [ ] **Step 4: Перевірка в браузері** (dev-сервери з `M:\projects\server-shell\.claude\launch.json`: `dashboard-server` 8090, `dashboard-web` 5173; синтетичні дані як у v2). На 1440 і 1024 px назви в «~/containers» видно, довга назва обрізана трикрапкою; заголовки над стовпцями вирівняні зі значеннями; на 375 px мітки видно, горизонтального скролу немає. Після перевірки зупинити dev-сервери.
- [ ] **Step 5:** Коміт `fix(web): container names in overview and column labels`.

### Task 5: Збірки — спільні схеми й розбір файлів

**Files:**
- Create: `packages/shared/src/packs.ts` (+ експорт в `index.ts`), `apps/server/src/packs/parse.ts`
- Test: `apps/server/test/packs/parse.test.ts`, `apps/server/test/fixtures/packs/` (вигадані файли)

**Interfaces:**
- Produces (shared, zod-схеми з типами):
  - `PackPlayerStats = { uuid, name, hours, deaths, mobKills, blocksMined, itemsCrafted, walkedKm, flownKm, swumKm, ridKm, jumps, damageDealt, damageTaken, trades, advancements, lastSeen: number|null }` (числа ≥ 0, години з одним знаком після коми не округлювати на сервері).
  - `PackAwardKind = 'deaths' | 'miner' | 'explorer' | 'slayer' | 'trader' | 'achiever'`; `PackAward = { kind, winner: { uuid, name } | null, value: number }`.
  - `PackSummary = { id, current: boolean, period: { start: number, end: number | null } | null, loader: { name: 'NeoForge'|'Forge'|'Fabric', version } | null, mods: number, worldBytes: number | null, players: number, totalHours: number }`.
  - `PackDetail = { summary: PackSummary, players: PackPlayerStats[] (за годинами спадно), awards: PackAward[6] }`.
  - `PacksList = { status: 'ok', current: string|null, packs: PackSummary[] } | { status: 'scanning' } | { status: 'not_configured' }`.
  - `PacksAll = { status: 'ok', packs: PackSummary[], hallOfFame: { name, uuids: string[], hours: Record<packId, number>, total: number }[], awards: PackAward[6], totals: { packs, players, hours } } | { status: 'scanning' } | { status: 'not_configured' }`.
- Produces (server `packs/parse.ts`, чисті функції):
  - `parsePlayerStats(json: string, uuid: string, name: string, mtimeMs: number): PackPlayerStats` — кидає на невалідному JSON.
  - `countAdvancements(json: string): number`.
  - `readNameMaps(usercache: string | null, usernamecache: string | null): Map<uuid, name>`; ім'я за замовчуванням — `uuid.slice(0, 8)`.
  - `detectLoader(rootEntries: string[], libraryDirs: { neoforge: string[], forge: string[] }): PackSummary['loader']`.
  - `periodFromLogs(logNames: string[], tz: string): { start, end } | null` — дати `YYYY-MM-DD` з імен `YYYY-MM-DD-N.log.gz`, початок/кінець доби в `tz`.
  - `computeAwards(players: PackPlayerStats[]): PackAward[]` — порядок kinds як у типі; нічия → менший `name` за алфавітом; усі нулі → `winner: null, value: 0`.

- [ ] **Step 1: Фікстури.** `fixtures/packs/pack-alpha/` з `server.properties` (`level-name=world`), `usercache.json` (`ded_control`, `Steve_01`), `world/stats/<uuid>.json` ×2, `world/advancements/<uuid>.json` (з `DataVersion`, двома виконаними звичайними, одним `minecraft:recipes/…` виконаним, одним `somemod:root` виконаним, одним невиконаним), `logs/2026-10-26-1.log.gz` (може бути порожнім gzip), `mods/a.jar`, `mods/b.jar`, `neoforge-21.1.259-installer.jar` (порожній). `pack-beta/`: Fabric-jar `fabric-server-mc.1.21.1-loader.0.19.2-launcher.1.1.1.jar`, `usernamecache.json` замість `usercache.json`, гравець `steve_01` (нижній регістр, інший UUID) і `Alex`.
- [ ] **Step 2: Тести** (`parse.test.ts`):
  - `parsePlayerStats`: `play_time` 72 000 → `hours: 1`; `mined` {a:10,b:5} → 15; `walk_one_cm` 150 000 + `sprint_one_cm` 50 000 → `walkedKm: 2`; `fly_one_cm` + `aviate_one_cm` → `flownKm`; `damage_dealt` 25 → `damageDealt: 2.5`; відсутні ключі → 0; `'{'` → throws.
  - `countAdvancements` на фікстурі → 2.
  - `readNameMaps`: usercache має пріоритет над usernamecache; обидва `null` → порожня мапа.
  - `detectLoader`: installer-jar → `{ name: 'NeoForge', version: '21.1.259' }`; fabric-jar → `{ name: 'Fabric', version: '0.19.2' }`; `libraries/net/minecraftforge/forge/1.20.1-47.2.0` → `{ name: 'Forge', version: '47.2.0' }`; нічого → `null`.
  - `periodFromLogs(['2026-10-26-1.log.gz','2026-12-12-3.log.gz','latest.log','debug-1.log.gz'], 'Europe/Kyiv')` → початок 26.10 00:00 Києва, кінець 12.12 23:59:59.999 Києва; без датованих → `null`.
  - `computeAwards`: переможці за кожним kind; нічия за алфавітом; усі нулі → `null`.
  - Run → FAIL.
- [ ] **Step 3:** Реалізувати схеми й функції. Досягнення: ключ ≠ `DataVersion`, значення-об'єкт з `done === true`, частина після першого `:` не починається з `recipes/`, не дорівнює `root` і не закінчується на `/root`. Відстані: див. специфікацію §5.4 (транспорт — `boat_one_cm`, `minecart_one_cm`, `horse_one_cm`, `pig_one_cm`, `strider_one_cm`), см → км діленням на 100 000.
- [ ] **Step 4:** `pnpm test` → PASS. Коміт `feat: pack stats parsing`.

### Task 6: Збірки — `PacksService`, маршрути, конфігурація, деплой

**Files:**
- Create: `apps/server/src/packs/service.ts`, `apps/server/src/routes/packs.ts`
- Modify: `apps/server/src/config.ts` (`PACKS_DIR` за замовчуванням `/packs`, `MC_PACK` необов'язковий рядок), `apps/server/src/app.ts` (`AppDeps.packs?`), `apps/server/src/main.ts`, `deploy/compose.yml`, `deploy/README.md`
- Test: `apps/server/test/packs/service.test.ts`, `apps/server/test/packs/routes.test.ts`, `apps/server/test/system.test.ts` (конфіг)

**Interfaces:**
- Consumes: Task 5.
- Produces: `class PacksService { constructor(opts: { dir: string; current: string | null; tz: string; logger; now?: () => number; refreshMs?: number /*600_000*/; worldSizeMs?: number /*3_600_000*/ }); start(): void; stop(): void; list(): PacksList; all(): PacksAll; detail(id: string): PackDetail | null; refresh(): Promise<void> }`.

- [ ] **Step 1: Тести сервісу** (копіюють фікстури в tmp-dir):
  - до першого `refresh()` → `list()` = `{status:'scanning'}`; dir не існує → `{status:'not_configured'}`;
  - після `refresh()` обидві збірки знайдено; `current` = `pack-alpha` має `period.end === null`; папки `all` і `.hidden` ігноруються;
  - зіпсований JSON одного гравця → гравця немає, решта є, одне `logger.warn` з `file` (Review Focus 1);
  - `steve_01` у pack-beta і `Steve_01` у pack-alpha (різні UUID) → один рядок залі слави з обома UUID і годинами в обох збірках (Review Focus 3);
  - гравець з `play_time` < 1200 тіків прихований;
  - без логів період береться з mtime файлів статистики;
  - повторний `refresh()` без змін у старій збірці не перечитує її файли статистики (лічильник викликів читання через ін'єкцію або перевірку mtime) — а поточну перечитує;
  - `worldBytes` = сума розмірів файлів `world/` (симлінки не відвідуються).
- [ ] **Step 2: Тести маршрутів:** без сесії `/api/packs`, `/api/packs/all`, `/api/packs/pack-alpha` → 401; з сесією → дані за схемами з `@sd/shared` (`safeParse` success); `/api/packs/nope`, `/api/packs/..%2F..%2Fetc` → 404 (Review Focus 2); `packs` не передано в `AppDeps` → маршрути не реєструються (як `history`), `/api/packs` → 404.
- [ ] **Step 3: Конфіг:** тест у `system.test.ts`, що `PACKS_DIR` за замовчуванням `/packs`, `MC_PACK` порожній → `null`.
- [ ] **Step 4:** Run → FAIL. Реалізувати. Читання файлів — `node:fs/promises`, послідовно в межах збірки (≤ 10 гравців). `start()`: `void refresh()` + `setInterval(refresh, refreshMs).unref()`. Перевірка змін старої збірки — максимум mtime серед файлів `stats/` і `advancements/`. `main.ts`: створити після `smart`, `start()` після `listen` (поруч з `tpsSampler.start()`), `stop()` в `onClose`.
- [ ] **Step 5: Деплой:** `compose.yml` — том `/home/maksym/minecraft-culture:/packs:ro`; в `environment:` `PACKS_DIR: /packs`, `MC_PACK: allthemods` з українським коментарем «міняти разом з томом /mc». `deploy/README.md` — розділ «Статистика збірок» (що монтується, як змінити поточну збірку, перевірки після деплою зі специфікації §11 для збірок).
- [ ] **Step 6:** `pnpm test` → PASS. Коміт `feat(server): packs stats api`.

### Task 7: Збірки — веб (Minecraft → Packs)

**Files:**
- Create: `apps/web/src/lib/packs.ts`, `apps/web/src/pages/minecraft/packs/{PacksPage,PackChips,PackFacts,Leaderboard,Awards,PlayerCard,AllPacks,Timeline,HallOfFame}.tsx`, `apps/web/src/pages/minecraft/McTabs.tsx`
- Modify: `apps/web/src/App.tsx` (маршрут `minecraft/packs`, lazy), `apps/web/src/pages/minecraft/MinecraftPage.tsx` (підвкладки зверху)
- Test: `apps/web/test/packs.test.tsx`

**Interfaces:**
- Consumes: схеми Task 5, маршрути Task 6.
- Produces: `usePacks()`, `usePacksAll()`, `usePack(id)` (TanStack Query, `refetchInterval` 10 хв); `awardTitle(kind)` → `most deaths` / `top miner` / `explorer` / `mob slayer` / `trader` / `achiever`; `formatHours(h)` → `212 h` (менше 10 — один знак: `3.5 h`).

- [ ] **Step 1: Тести:**
  - `McTabs`: на `/minecraft` активна `server`, на `/minecraft/packs` — `packs`; пункт меню `Minecraft` активний на обох.
  - `/minecraft/packs` без `?pack` → вигляд all packs: таймлайн з кожною збіркою, що має період; таблиця залі слави з колонками збірок і `total`, відсортована за `total`; 6 номінацій.
  - `?pack=pack-alpha`: чіп активний; довідка (`period`, `loader NeoForge 21.1.259`, `mods 2`, `world`, `players`, `total`); таблиця лідерів за годинами; 6 номінацій; картка гравця показує лідера, клік на інший нік — його.
  - невідомий `?pack=x` → вигляд all packs (без помилки).
  - `status: 'scanning'` → заглушка `scanning packs…`; `not_configured` → `packs not configured`.
  - на 375 px таблиця залі слави в контейнері з `overflow-x-auto`, сторінка без горизонтального скролу.
  - Run → FAIL.
- [ ] **Step 2:** Реалізувати за макетом A + all packs (кольори таймлайну з `--ac`, `--info`, `--c2`, `--warn`, `--ac2` по колу). Розкладка ≥1024 px: довідка на всю ширину; лідери (7 колонок) і номінації (5 колонок) поруч; картка гравця на всю ширину. Нижче 1024 — одна колонка.
- [ ] **Step 3:** `pnpm test` → PASS. Перевірка в браузері на синтетичних збірках у scratchpad (`devpacks/` з фікстур Task 5, `PACKS_DIR` у `apps/server/.env`): 1440 і 375 px. Зупинити dev-сервери.
- [ ] **Step 4:** Коміт `feat(web): packs tab`.

### Task 8: Тамагочі

**Files:**
- Modify: `apps/web/src/pages/overview/MoodWindow.tsx`, `apps/web/src/lib/mood.ts`, `apps/web/src/styles/motion.css`
- Create: `apps/web/src/pages/overview/Pulse.tsx`, `apps/web/src/pages/overview/MoodStrip.tsx`
- Test: `apps/web/test/mood.test.ts`, `apps/web/test/mood-window.test.tsx`

**Interfaces:**
- Consumes: `useMood()`, `useSmart()`, канал `metrics`, `/api/metrics/history` (`MetricsPoint[]`).
- Produces (у `lib/mood.ts`): `vitals(snapshot, smart) → { energy: number|null, fullness: number|null, health: { value: number|null, bad: boolean }, warmthC: number|null }`; `pulseBpm(cpuAvg30s) = 50 + cpu` обмежено 50…150; `warmthTone(c)` → `ok` (<70) | `warn` (70–79) | `bad` (≥80); `moodTimeline(points, tz, now) → { start: number, mood: Mood | null }[48]` — відрізки по 30 хв за останні 24 год, настрій через `nextMood` по середньому CPU і максимальній температурі відрізка, відрізок без точок → `null`.

- [ ] **Step 1: Тести:**
  - `vitals`: cpu 7 % → energy 93; RAM used 39 % → fullness 61; SMART `wearPercent` 3 → health 97, не bad; `mediaErrors` 1 → bad; SMART `configured:false` → health `null`; температура `null` → warmthC `null` (Review Focus 5).
  - `pulseBpm(0)` 50, `(82)` 132, `(150)` 150. `warmthTone(69)` ok, `(70)` warn, `(80)` bad.
  - `moodTimeline`: 48 відрізків; нічні точки з cpu 5 % → `sleep`; денні 20 % → `calm`; 85 % → `sweat`; порожній масив → усі `null`.
  - `MoodWindow`: показує підпис настрою, 4 шкали з мітками `energy`, `fullness`, `health`, `warmth` і значеннями, `mood · 24 h` зі смужкою з 48 відрізків (кожен з `title`, наприклад `03:00 · sleeping`; колір: sleep — `--s1`, calm — `--ac`, sweat — `--bad`, `null` — `--s0`); SMART не налаштовано → у health `—`.
  - Run → FAIL.
- [ ] **Step 2:** Реалізувати за макетом B. Пульс — SVG-полілінія з `stroke-dashoffset`-анімацією, тривалість циклу `60 / bpm` с, задана через CSS-змінну; похитування спрайта — клас з `motion.css`; обидва вимикаються в `@media (prefers-reduced-motion: reduce)`.
- [ ] **Step 3:** `pnpm test` → PASS. Перевірка в браузері: картка заповнена, без порожнього місця, на 375 px шкали не налазять. Зупинити dev-сервери.
- [ ] **Step 4:** Коміт `feat(web): tamagotchi mood card`.

### Task 9: Фінальна перевірка гілки (виконує контролер)

- [ ] Повний прогін: `pnpm exec prettier --check .`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- [ ] Перевірка в браузері всіх вкладок англійською на 1440 і 375 px; кирилиця в UI лише в даних (чат гравців).
- [ ] Зібрати для власника кроки після злиття: `deploy/deploy.sh` (новий том `/packs`), перевірки зі специфікації §11. Sudo-кроків немає.
