# Розгортання на strlts-server

Тут усе, що потрібно, щоб запустити панель на сервері: образ (`Dockerfile`), `compose.yml`
(панель + docker-socket-proxy), шаблон секретів `.env.example`, скрипт `deploy.sh`.

Як це влаштовано:

- **dashboard** — сама панель. Мережа хоста, порт `8090`. З хоста бачить лише один файл,
  `/etc/os-release` → `/host/etc/os-release` (назва ОС; `statfs` цього файлу дає диск кореня
  хоста), теку Minecraft лише для читання (`/mc`), усі збірки лише для читання (`/packs`,
  див. «Статистика збірок»), дані (історія метрик) — у томі
  `dashboard-data`. Файлова система контейнера лише для читання, без capabilities, ліміт 512 МБ.
- **Чому не весь корінь хоста.** Панель працює як uid 1000, тобто той самий користувач, що
  `maksym`. З `/` у контейнері вона могла б прочитати все, що читає `maksym`: SSH-ключі,
  `.env` з секретами, файли інших проєктів, сокети на хості. Тож якщо панель зламають, зловмисник
  отримав би все це. Тому змонтований лише `os-release`.
- Логи всіх трьох контейнерів (панель, proxy, Minecraft) обмежені: `json-file`, до 3 файлів по
  50 МБ.
- **socket-proxy** — єдиний шлях панелі до Docker, лише на `127.0.0.1:2375`. Дозволяє: список,
  стан і пам'ять контейнерів, події, логи, `start`, `stop`, `restart` і `kill` (`kill` іде в
  комплекті з `ALLOW_RESTARTS`). Ці дії proxy дозволяє для **будь-якого** контейнера, включно
  з самою панеллю і proxy. Усе інше (створення контейнерів, `exec`, образи, томи, мережі) —
  `403`.
- Обидва контейнери мають мітку `dashboard.protected=true`, і панель дозволяє їм лише
  перезапуск. Це захист лише на рівні коду панелі: proxy про мітку не знає, тож будь-хто, хто
  дістанеться до `127.0.0.1:2375` на сервері, може їх зупинити.
- Секрети — лише в `deploy/.env` на сервері (права `600`), у git його немає.

## Встановлення (перший раз)

На сервері, без sudo:

```sh
git clone https://github.com/mstrilec/server-dashboard.git ~/server-dashboard
cd ~/server-dashboard
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env
```

Далі заповнити `deploy/.env`:

1. **Пароль.** Власник на своєму ПК (у клоні репо, після `pnpm install`) запускає
   `pnpm --filter server hash-password`, двічі вводить пароль — у вивід потрапляє лише
   argon2-хеш. Пароль нікуди не передається, на сервер іде тільки хеш.
   Хеш вставити **в одинарних лапках**: `DASHBOARD_PASSWORD_HASH='$argon2id$v=19$...'`.
   Без лапок compose сприйме кожен `$` як змінну і зіпсує хеш.
2. **SESSION_SECRET** — `openssl rand -hex 32`.
3. **RCON_PASSWORD** — `openssl rand -hex 24`. Цей самий пароль потім іде в
   `deploy/minecraft/.env` і в `server.properties` (розділ «Переїзд Minecraft»).

Решта значень у шаблоні вже правильні.

Запуск:

```sh
deploy/deploy.sh --no-pull
```

Очікувано: в кінці `deploy: done`; `docker compose -f deploy/compose.yml ps` показує
`dashboard` у стані `healthy` і `socket-proxy` у стані `running`. Якщо щось не піднялось,
скрипт сам виведе останні 100 рядків логів і завершиться з кодом 1.

## Перевірки після запуску

```sh
# proxy: створення контейнера заборонене, список — дозволений
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:2375/containers/create   # 403
curl -s http://127.0.0.1:2375/containers/json                                              # JSON-список
# панель без входу нічого не віддає
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8090/api/containers              # 401
# pokedrop не постраждав
curl -sI https://strlts-server.taila1be08.ts.net                                           # 200
# з хоста в контейнері лише os-release: має бути рівно /host/etc/os-release
docker exec server-dashboard-dashboard-1 find /host
```

Останнє: панель працює як uid 1000 (той самий, що `maksym`), тому корінь хоста в неї не
змонтований (див. вище). `find /host` має показати лише `/host`, `/host/etc` і
`/host/etc/os-release`. Будь-що інше (наприклад, `/host/run/docker.sock` чи `/host/home`)
означає, що в `compose.yml` повернувся ширший том, і це треба розібрати до кроків власника.

Після входу (cookie через `curl -c`) знімок метрик має збігатися з хостом у межах похибки:
RAM — `free -b`, температура — `sensors` або `/sys/class/hwmon`, аптайм — `uptime -s`.
Диск — з `df -B1 /`: «використано» на огляді = стовпець `Used`, «всього» = `1B-blocks`,
відсоток = `Use%` (як і `df`, панель не рахує зарезервовані для root блоки ні зайнятими, ні
вільними, тому `Used + Avail` менше за `1B-blocks`). Якщо диск показує «—», то файл
`/host/etc/os-release` у контейнері не читається.

**Перевірки v2.** Без сесії ці шляхи теж віддають `401`:

```sh
for p in /api/system /api/disk/smart '/api/history/players?range=all' /api/minecraft/schedule; do
  curl -s -o /dev/null -w "$p %{http_code}\n" "http://127.0.0.1:8090$p"   # 401
done
docker compose -f deploy/compose.yml logs dashboard | grep 'minecraft log backfill done'
```

Рядок backfill з'являється при першому старті. Через годину роботи Minecraft графік TPS має
близько 60 точок.

## Кроки власника (потрібен sudo)

Ці дві команди виконує власник сам.

**Доступ із домашньої мережі.** Порт 8090 відкривається лише для LAN:

```sh
sudo ufw allow from 192.168.0.0/24 to any port 8090 proto tcp comment 'server-dashboard LAN'
```

Перевірка: з ПК відкривається `http://192.168.0.222:8090`, вхід працює.

**Доступ із телефона через Tailscale** (лише в tailnet, не в інтернет — це `serve`, не `funnel`):

```sh
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8090
```

Перевірка: `tailscale serve status` показує Funnel на 443 (як і було) і serve на 8443 **без**
Funnel; з телефона з Tailscale відкривається `https://strlts-server.taila1be08.ts.net:8443`.

Відкат: `sudo tailscale serve --https=8443 off`.

**Cookie через Tailscale має бути `Secure`.** Увійди з телефона чи ПК на
`https://strlts-server.taila1be08.ts.net:8443` і в DevTools (Application → Cookies) переконайся,
що в cookie `sd_session` стоїть `Secure`. Панель ставить `Secure`, коли запит прийшов по HTTPS, а
про це їй каже заголовок `X-Forwarded-Proto: https` від `tailscale serve`. Цей заголовок
панель приймає лише від `127.0.0.1` (`trustProxy: '127.0.0.1'` у `apps/server/src/app.ts`), а
`tailscale serve` ходить на панель саме з `127.0.0.1`. Від інших адрес заголовок ігнорується,
тож підробити HTTPS з LAN не вийде. Якщо `Secure` немає, значить `tailscale serve` не надіслав
`X-Forwarded-Proto` (стара версія Tailscale). Тоді онови Tailscale
(`sudo apt update && sudo apt install --only-upgrade tailscale`), перезайди і перевір знову.
Вхід працює і без `Secure`, бо шлях до телефона все одно під TLS Tailscale, але **не**
розширюй `trustProxy` на інші адреси, щоб це обійти.

**`maksym` не має бути оператором Tailscale:**

```sh
tailscale debug prefs | grep -i operator
```

Має бути порожньо або `"OperatorUser": ""`. Оператор може без sudo змінювати `serve`/`funnel`,
тобто відкрити панель (чи що завгодно) в інтернет. Якщо там стоїть `maksym`, прибери:
`sudo tailscale set --operator=`.

## Змінні середовища v2

Дві змінні налаштовуються в `deploy/.env`; якщо змінної немає або вона порожня, діє типове
значення. У `deploy/.env.example` вони закоментовані з типовими значеннями.

| Змінна      | Типово        | Що означає                                                                         |
| ----------- | ------------- | ---------------------------------------------------------------------------------- |
| `TIMEZONE`  | `Europe/Kyiv` | Часовий пояс (IANA) для інтерфейсу, neofetch і розкладу нічного перезапуску.       |
| `MC_LOG_TZ` | `UTC`         | Часовий пояс міток часу в журналах Minecraft (`latest.log`); потрібен для історії. |

`SMART_PATH` (`/smart/nvme0.json`) через `.env` не змінюється: він жорстко заданий у блоці
`environment:` у `deploy/compose.yml` (той блок перекриває `env_file`) разом із томом
`/var/lib/strlts-smart:/smart:ro`. Щоб змінити шлях, правлять обидва місця в `compose.yml`.

Інші змінні (`DATA_DIR`, `MC_DATA_DIR`, `HOST_ROOT`) теж задані в `compose.yml`: `/data`, `/mc`,
`/host`.

## SMART

Хостовий таймер `strlts-smart.timer` раз на годину (і через 2 хвилини після завантаження)
знімає `smartctl --json=c -a /dev/nvme0` у `/var/lib/strlts-smart/nvme0.json`. Панель читає
цей файл через том `/var/lib/strlts-smart:/smart:ro` (`SMART_PATH=/smart/nvme0.json`).
Контейнер до диска доступу не має. Файл пишеться атомарно (спершу `.tmp`, потім `mv`).

Встановлення (потрібен sudo; ставить `smartmontools`, вимикає `smartd`, вмикає таймер і
одразу знімає перший звіт):

```sh
sudo bash ~/server-dashboard/deploy/smart/install.sh
```

Перевірка:

```sh
systemctl status strlts-smart.timer
ls -l /var/lib/strlts-smart/nvme0.json
```

Поки скрипт не запускали, каталогу на хості немає: Docker створює його порожнім при першому
старті панелі, і вікно SMART показує «SMART не налаштовано». Це нормальний стан до
встановлення.

`smartd` вимкнено навмисно: фонова служба нам не потрібна, знімок робить лише цей таймер.

Відкат (прибирає таймер, юніти й `/var/lib/strlts-smart`; пакет `smartmontools` лишається,
команду можна запускати повторно):

```sh
sudo bash ~/server-dashboard/deploy/smart/install.sh --rollback
```

## Нічний перезапуск Minecraft

Панель сама перезапускає Minecraft щоночі. Як це відбувається:

1. За 5 хвилин, за 1 хвилину і за 10 секунд до перезапуску в чат йдуть попередження (RCON `say`).
2. Далі `save-all flush`. Якщо збереження не вдалося, перезапуск **скасовується**, а в чат іде
   «Перезапуск скасовано».
3. Звичайний перезапуск контейнера через панель (як кнопка «перезапустити»), потім панель чекає
   до 15 хвилин, доки сервер стане здоровим.

Налаштування: у панелі, вікно Minecraft → «нічний перезапуск» (час і вимикач). Типово 05:00 за
Києвом. Налаштування лежить у `/data/mc-history.db`.

- Пропущений запуск не навздоганяється: якщо панель була вимкнена о 05:00, цієї ночі перезапуску
  не буде.
- Якщо панель перезапустили посеред відліку, Minecraft **не** перезапуститься.
- Вимкнути: перемикач у тому ж вікні панелі.

## Історія Minecraft

Панель збирає історію гравців і TPS:

- читає журнали з `/mc/logs` (том `/mc` лише для читання, він уже підключений);
- при першому старті один раз робить backfill старих `*.log.gz`; у логах панелі з'являється
  рядок `minecraft log backfill done` з кількістю подій (`events`);
- поки Minecraft працює, щохвилини записує TPS (зберігається 30 днів);
- усе лежить у `/data/mc-history.db` (том `dashboard-data`).

Перебудувати історію з нуля: зупинити панель, видалити `mc-history.db*` з тому `dashboard-data`
і запустити знову: backfill пройде заново. Це також скидає налаштування нічного перезапуску
до 05:00.

```sh
docker compose -f deploy/compose.yml stop dashboard
docker run --rm -v server-dashboard_dashboard-data:/data alpine sh -c 'rm -f /data/mc-history.db*'
docker compose -f deploy/compose.yml up -d dashboard
```

## Статистика збірок

Вкладка Minecraft → Packs показує статистику всіх збірок: гравці, години, номінації, зала
слави. Дані панель бере з файлів самих збірок і нічого туди не пише.

- **Що монтується.** Уся тека `/home/maksym/minecraft-culture` → `/packs`, **лише для
  читання** (`:ro` у `compose.yml`). Збірка — кожна її підтека з `server.properties` або
  `world/stats`. Панель читає `world/stats/*.json`, `world/advancements/*.json`,
  `usercache.json`/`usernamecache.json`, імена файлів у `logs/` і `mods/` (логи не
  розпаковуються) і рахує розмір `world/`. Тека з назвою `all` і теки, що починаються з
  крапки, ігноруються.
- **Змінні** (обидві в `environment:` у `compose.yml`): `PACKS_DIR=/packs` і `MC_PACK` — назва
  теки поточної збірки (`allthemods`). Якщо `/packs` немає, вкладка показує `packs not
configured`, решта панелі працює.
- **Період збірки.** Початок — перший датований лог (`РРРР-ММ-ДД-N.log.gz`), кінець
  збірки, що вже не поточна, — останній день її логів або час зміни `logs/latest.log`, якщо
  він новіший (вміст логів не читається). Дні рахуються в часовому поясі панелі (`TIMEZONE`).
- **Оновлення.** Перше сканування — у фоні після старту панелі (поки воно йде, вкладка показує
  завантаження). Далі кожні 10 хвилин: поточна збірка перечитується повністю (розмір світу —
  раз на годину), інші — лише якщо змінились файли в `stats/` чи `advancements/`.

**Як змінити поточну збірку.** У `deploy/compose.yml` поміняти разом два місця: том
`/home/maksym/minecraft-culture/<збірка>:/mc:ro` і `MC_PACK: <збірка>`. Потім
`deploy/deploy.sh --no-pull`. Якщо поміняти лише одне, історія і стан сервера (з `/mc`) і
позначка `now` у Packs показуватимуть різні збірки.

Перевірки після деплою:

```sh
# без входу статистика не віддається: 401 на кожен
for u in /api/packs /api/packs/all /api/packs/allthemods; do
  curl -s -o /dev/null -w "$u %{http_code}\n" "http://127.0.0.1:8090$u"
done
# /packs лише для читання: має бути помилка «Read-only file system»
docker exec server-dashboard-dashboard-1 touch /packs/x
# години гравців поточної збірки з файлів (play_time / 72000) — звірити з лідерами у вкладці
docker exec server-dashboard-dashboard-1 node -e '
const fs = require("fs"), d = "/packs/allthemods/world/stats";
for (const f of fs.readdirSync(d)) {
  const c = JSON.parse(fs.readFileSync(d + "/" + f, "utf8")).stats["minecraft:custom"] ?? {};
  console.log(f, ((c["minecraft:play_time"] ?? 0) / 72000).toFixed(2));
}'
```

Для старої збірки — те саме з її текою замість `allthemods`. Гравці, які грали менше хвилини,
у вкладці не показуються.

## Оновлення

```sh
cd ~/server-dashboard && deploy/deploy.sh
```

Скрипт робить `git pull --ff-only`, перезбирає образ і чекає, доки панель стане healthy.
`--no-pull` — перезібрати без оновлення коду.

## Відкат панелі

- Повернути попередню версію: `git checkout <коміт> && deploy/deploy.sh --no-pull`
  (потім `git checkout main`, коли виправлення буде в main).
- Прибрати панель зовсім: `docker compose -f deploy/compose.yml down` — для панелі це
  нормально, історія метрик лишається в томі `dashboard-data`. Далі прибрати доступ:
  `sudo tailscale serve --https=8443 off` і
  `sudo ufw delete allow from 192.168.0.0/24 to any port 8090 proto tcp`.

## Як вийти з усіх сесій

Сесії зберігаються лише в cookie (на сервері їх немає), тому відкликати вхід можна тільки
заміною ключа: новий `SESSION_SECRET` (`openssl rand -hex 32`) у `deploy/.env`, потім
`deploy/deploy.sh --no-pull`. Усі пристрої, включно з твоїм, доведеться залогінити знову.
Те саме, якщо змінюєш пароль — заміни і хеш, і `SESSION_SECRET`.

## Важливо

- Для Minecraft користуйся `docker compose stop`, а не `down`. `down` видаляє контейнер, і
  панель його не знайде (кнопка «Запустити» скаже, що контейнера немає). Для панелі `down`
  можна.
- Рекомендація (не блокує): закріпи `192.168.0.222` за сервером у DHCP роутера. Якщо адреса
  зміниться, LAN-адреса панелі зміниться теж, і вхід з неї перестане працювати, доки не
  оновиш `DASHBOARD_ORIGINS`.
- Порти, опубліковані Docker (`ports:`), обходять UFW. Тому панель працює в мережі хоста
  (її захищає правило UFW вище), а proxy і RCON опубліковані лише на `127.0.0.1`.

## Переїзд Minecraft

Сервер `~/minecraft-culture/allthemods` (NeoForge 21.1.259, MC 1.21.1, 470 модів) переїжджає
з ручного `./run.sh` у контейнер `itzg/minecraft-server` (`deploy/minecraft/compose.yml`,
проєкт `minecraft`). Файли сервера лишаються на місці — тека просто монтується в `/data`.
Панель знаходить контейнер за міткою `dashboard.kind=minecraft`.

- `restart: "no"`: після перезавантаження сервера Minecraft сам не стартує — запускай з
  панелі або `docker compose start`.
- Зупинка: **`docker compose stop`, а не `down`**. `stop` дає серверу до 120 с, щоб зберегти
  світ; `down` ще й видаляє контейнер, після чого панель його не знайде.
- Порт 25588 опублікований Docker-ом для всіх (як і зараз: він прокинутий на роутері й
  відкритий в UFW). RCON — лише `127.0.0.1:25575`, для панелі.
- Мережа контейнера — міст `mc-net`; правило `docker-lan-egress` (оновлене в репо
  server-shell) не пускає контейнер у LAN і Tailscale (крок 15.6).

### Що показала перевірка itzg (тег `2026.12.0`, скрипти образу і mc-image-helper)

- **(а) `SKIP_SERVER_PROPERTIES=true` справді нічого не пише.** Скрипт
  `start-setupServerProperties` при `true` лише логує `Skipping setup of server.properties` і
  не створює й не змінює файл. Тому `server-port`, `online-mode` тощо лишаються як є, а
  `ENABLE_RCON`/`RCON_PORT`/`RCON_PASSWORD` у `server.properties` **не** потрапляють — RCON
  вмикається вручну (крок 15.3). Ці змінні все одно потрібні: з них образ налаштовує свій
  `rcon-cli` (`docker exec ... rcon-cli list`).
- **(б) Запуск рівно як у `run.sh` збірки, без інсталятора.** `TYPE=CUSTOM` з
  `CUSTOM_JAR_EXEC='@user_jvm_args.txt @libraries/net/neoforged/neoforge/21.1.259/unix_args.txt'`.
  Образ не завантажує й не запускає інсталятор NeoForge, не чіпає `libraries/`, `run.sh` і
  `user_jvm_args.txt` (з `TYPE=NEOFORGE` він би перевстановив NeoForge і перезаписав
  `user_jvm_args.txt` на кожному старті). Java отримує
  `java -Xmx16G -Xms8G @user_jvm_args.txt @libraries/.../unix_args.txt` — ті самі аргументи, що
  й `./run.sh`; `-Xms8G -Xmx16G` з `user_jvm_args.txt` стоять пізніше і так чи інакше
  перемагають. Java в образі та сама, що на хості (Temurin 21.0.13.1).
- **(в) Healthcheck образу ходить на `SERVER_PORT`.** `mc-health` виконує
  `mc-monitor status --host localhost --port ${SERVER_PORT:-25565}`, тож `SERVER_PORT=25588`
  обов'язковий. Типовий healthcheck образу (`start-period=2m`) для модпаку закороткий, тому в
  compose `start_period: 10m`.
- Інше: `UID/GID=1000` збігаються з `maksym`; образ робить `chown -R` теки, лише якщо її
  власник не 1000, — тут не зробить нічого. Образ додає в теку `.rcon-cli.env`,
  `.rcon-cli.yaml`, порожню `plugins/`, а Java — `.cache/` і `.local/`; збірці вони не заважають.

### Кроки (виконано 2026-12-10)

**15.2** Старий сервер зупинений (`pgrep -x java` порожньо), повна копія теки:

```sh
cp -a ~/minecraft-culture/allthemods ~/backups/allthemods-pre-docker-20261210
# контрольні суми для звірки після переїзду
cd ~/minecraft-culture/allthemods
find libraries -type f -print0 | sort -z | xargs -0 sha256sum > ~/backups/libraries-pre-docker.sha256
sha256sum run.sh user_jvm_args.txt server.properties startserver.sh > ~/backups/files-pre-docker.sha256
```

Копія збігається з оригіналом за розміром (11 486 994 726 байт) і кількістю файлів (39 475).

**15.3** Пробний прогін образу з `SETUP_ONLY=true` на копії теки без світу: образ лише вивів
команду запуску і не змінив жодного наявного файлу. Потім RCON у `server.properties` — рівно
три рядки (`enable-rcon=true`, `rcon.port=25575`, `rcon.password=<RCON_PASSWORD з deploy/.env>`),
копія до змін — `server.properties.pre-docker`. `deploy/minecraft/.env` (600) містить лише
`RCON_PASSWORD`.

**15.4** Запуск:

```sh
cd ~/server-dashboard/deploy/minecraft && docker compose up -d
docker logs -f minecraft-minecraft-1    # до рядка "Done ("
```

Звірка після старту:

```sh
cd ~/minecraft-culture/allthemods
sha256sum -c --quiet ~/backups/libraries-pre-docker.sha256 && echo libraries OK
sha256sum -c ~/backups/files-pre-docker.sha256   # run.sh, user_jvm_args.txt, startserver.sh — OK;
                                                  # server.properties — FAILED (3 рядки RCON)
docker exec minecraft-minecraft-1 rcon-cli list
docker exec minecraft-minecraft-1 rcon-cli "neoforge tps"
```

Результат 2026-12-10: `libraries/` 102/102 OK, `run.sh` і `user_jvm_args.txt` без змін, TPS 20,
`say` з кирилицею доходить у чат як є, панель бачить контейнер (`status: running`, `rconProblem: null`).

**15.5** (власник) Вхід у гру на `192.168.0.222:25588` (і друг ззовні) — світ і база на місці.

**15.6** [власник, sudo] Оновити правило LAN (файл `docker-lan-egress` з репо server-shell
скопіювати на сервер у `~/hardening/files/`):

```sh
sudo install -m 755 ~/hardening/files/docker-lan-egress /usr/local/sbin/docker-lan-egress && sudo systemctl restart docker-lan-egress
```

Перевірка: `sudo iptables -S DOCKER-USER | grep mc-net` — DROP для 192.168/16, 10/8,
100.64/10, 169.254/16; з контейнера
`docker exec minecraft-minecraft-1 bash -c 'timeout 3 bash -c "</dev/tcp/192.168.0.1/80"'`
→ помилка або тайм-аут; гравці з LAN і Tailscale заходять як раніше.

**15.7 Відкат** (лише за потреби). Образ файлів збірки не змінює, тож досить зупинити
контейнер, повернути `server.properties` і запустити як раніше:

```sh
cd ~/server-dashboard/deploy/minecraft && docker compose stop
cd ~/minecraft-culture/allthemods
cp server.properties.pre-docker server.properties
./run.sh    # як раніше (tmux/screen)
```

Якщо пошкоджено світ — **до** запуску `./run.sh`, поки сервер стоїть, відсунути його вбік і
повернути копію:

```sh
cd ~/minecraft-culture/allthemods
mv world world.damaged-$(date +%Y%m%d-%H%M)
cp -a ~/backups/allthemods-pre-docker-20261210/world world
```

**15.8** Видалити `~/backups/allthemods-pre-docker-20261210` (≈11 GB) — лише коли власник скаже,
що все гаразд.
