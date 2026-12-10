# Розгортання на strlts-server

Тут усе, що потрібно, щоб запустити панель на сервері: образ (`Dockerfile`), `compose.yml`
(панель + docker-socket-proxy), шаблон секретів `.env.example`, скрипт `deploy.sh`.

Як це влаштовано:

- **dashboard** — сама панель. Мережа хоста, порт `8090`. З хоста бачить лише один файл,
  `/etc/os-release` → `/host/etc/os-release` (назва ОС; `statfs` цього файлу дає диск кореня
  хоста), теку Minecraft лише для читання (`/mc`), дані (історія метрик) — у томі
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
- **(б) `TYPE=NEOFORGE` на наявній інсталяції — перший старт ОДИН РАЗ запустить інсталятор.**
  `mc-image-helper install-neoforge` пропускає встановлення, лише якщо в `/data` є його
  маніфест з тією самою версією MC, NeoForge і URL інсталятора. Сервер ставили вручну,
  маніфесту немає, тож на першому старті образ завантажить інсталятор NeoForge **21.1.259**
  (тієї самої версії) і виконає `--installServer` у `/data`: оновить `libraries/` і
  `run.sh`/`run.bat`, запише маніфест. `mods/`, `world/`, `config/` і `server.properties`
  інсталятор не чіпає. Наступні старти нічого не встановлюють.
  Крім того, якщо образ запускає сервер через `run.sh` (у лозі
  `Using Forge supplied run.sh script...`), він **перезаписує `user_jvm_args.txt`** рядком
  `$JVM_XX_OPTS -Xms8G -Xmx16G ...`. Тому в `JVM_XX_OPTS` мають бути всі флаги з
  `user_jvm_args.txt` (без `-Xms/-Xmx`), а сам файл перед стартом копіюється (крок 15.3).
  Чи погоджуємось на це — вирішує власник (крок «перед 15.4» нижче).
- **(в) Healthcheck образу ходить на `SERVER_PORT`.** `mc-health` виконує
  `mc-monitor status --host localhost --port ${SERVER_PORT:-25565}`, тож `SERVER_PORT=25588`
  обов'язковий. Типовий healthcheck образу (`start-period=2m`) для модпаку закороткий, тому в
  compose `start_period: 10m`.
- Інше: `UID/GID=1000` збігаються з `maksym`; образ робить `chown -R` теки, лише якщо її
  власник не 1000, — тут не зробить нічого. `eula.txt` образ перезапише на `eula=true`.

Ще не перевірено (дивитись у лозі на кроці 15.4): чи інсталятор 21.1.259 відпрацює без
помилок на наявній теці і чим образ запускає сервер — `run.sh` чи shim-jar.

### Кроки

**15.2** (Claude, на сервері) Старий сервер зупинений, бекап світу:

```sh
pgrep -af java                   # порожньо
ss -tln | grep 25588             # порожньо
ls ~/minecraft-culture/allthemods/mods | wc -l   # записати кількість модів
mkdir -p ~/backups && cp -a ~/minecraft-culture/allthemods/world ~/backups/world-pre-docker-20261209
du -sh ~/minecraft-culture/allthemods/world ~/backups/world-pre-docker-20261209   # однаково (≈11 GB)
```

**15.3** (Claude) Копії файлів, які образ або інсталятор змінить, і RCON:

```sh
cd ~/minecraft-culture/allthemods
cp -a server.properties server.properties.pre-docker
cp -a user_jvm_args.txt user_jvm_args.txt.pre-docker
cp -a run.sh run.sh.pre-docker
cp -a libraries libraries.pre-docker
```

У `server.properties` змінити лише три рядки: `enable-rcon=true`, `rcon.port=25575`,
`rcon.password=<RCON_PASSWORD з deploy/.env>`. `diff server.properties.pre-docker
server.properties` показує рівно ці 3 рядки.

```sh
cd ~/server-dashboard/deploy/minecraft
cp .env.example .env && chmod 600 .env
# флаги JVM без -Xms/-Xmx, одним рядком — вставити в JVM_XX_OPTS='...'
# tr -d '\r' — файл міг прийти з Windows; sed прибирає і цілі рядки-коментарі, і "# ..." у кінці рядка
tr -d '\r' < ~/minecraft-culture/allthemods/user_jvm_args.txt.pre-docker \
  | sed 's/#.*//' | tr -s ' \t\n' '\n' | grep -vE '^-Xm[sx]' | grep -v '^$' | paste -sd' '
```

У `.env`: `RCON_PASSWORD` (той самий, що в `deploy/.env`) і `JVM_XX_OPTS` в одинарних лапках.
Без них compose відмовиться стартувати.

Якщо команда нічого не вивела (у файлі лише `-Xms/-Xmx` і коментарі), постав
`JVM_XX_OPTS='-Dfile.encoding=UTF-8'`. На Java 21 це й так типове значення, тобто флаг нічого не
змінює. Порожнім `JVM_XX_OPTS` лишати не можна, і це навмисно: у `compose.yml` стоїть
`${JVM_XX_OPTS:?}`, а не `${JVM_XX_OPTS:-}`. Образ перезаписує `user_jvm_args.txt`, тож якщо
забути перенести флаги, вони тихо зникли б. Перевірка `:?` це ловить, а явний нейтральний флаг
означає «флагів справді немає».

**[власник вирішує] перед 15.4.** Без «так» від власника переїзд зупиняється тут. Що
станеться, якщо запустити контейнер з `TYPE=NEOFORGE` (див. (б)):

- на першому старті образ завантажить інсталятор NeoForge 21.1.259 (тієї самої версії) і
  запустить його в теці сервера: він перезапише `libraries/` і `run.sh`;
- `user_jvm_args.txt` образ перезаписує на **кожному** старті (якщо запускає через `run.sh`) —
  флагами з `JVM_XX_OPTS` плюс `-Xms8G -Xmx16G`;
- `mods/`, `world/`, `config/` і `server.properties` не чіпаються (крім 3 рядків RCON з
  кроку 15.3, які ми міняємо самі);
- копії `libraries/`, `run.sh`, `user_jvm_args.txt` і світу зроблені на кроках 15.2–15.3,
  тож усе повертається кроком 15.7.

Якщо власник каже «ні» — контейнер не запускаємо, сервер лишається на `./run.sh`. Розглянута
альтернатива: `TYPE=CUSTOM` з наявним стартовим скриптом, без інсталятора. Її треба окремо
перевірити, бо `CUSTOM_SERVER` в образі очікує один jar, а NeoForge стартує через
`@libraries/.../unix_args.txt`. Рішення записати сюди.

**15.4** Запуск:

```sh
cd ~/server-dashboard/deploy/minecraft && docker compose up -d
docker logs -f minecraft-minecraft-1    # до рядка "Done ("
```

Очікувано: один раз — встановлення NeoForge 21.1.259 (див. (б)), без завантаження модів;
у лозі стільки ж модів, скільки в `logs/latest.log` до переїзду (470);
`ls mods | wc -l` — як на кроці 15.2; `grep online-mode server.properties` → `false`;
`diff server.properties.pre-docker server.properties` — ті самі 3 рядки RCON.

Рядки консолі мають починатися з `[` (час і потік, наприклад `[12:34:56] [Server thread/INFO]`),
а не з `> ` (запрошення JLine; контейнер має `tty: true`):

```sh
docker logs --tail 20 minecraft-minecraft-1 | cut -c1-40
```

Якщо бачиш `> ` чи сміття з керувальних символів, у консолі панелі буде те саме. Тоді додай
`-Dterminal.jline=false` у кінець `JVM_XX_OPTS` у `deploy/minecraft/.env` і перестворіть
контейнер: `docker compose up -d`.

**15.5** (з власником) Вхід у гру на `192.168.0.222:25588` (і друг ззовні, якщо є) — світ і
база на місці; `docker exec minecraft-minecraft-1 rcon-cli list` відповідає. Звірити формат
`neoforge tps` з тестом Task 7 (якщо відрізняється — виправити окремим комітом).

Кирилиця через RCON: на вкладці Minecraft у панелі введи `say Перевірка: привіт` і подивись у
чат гри. Має бути саме `[Server] Перевірка: привіт`, а не `?????` чи кракозябри. Тим самим шляхом
панель шле `say Сервер зупиняється` перед зупинкою. Якщо текст зіпсований, записати сюди і
виправити окремим комітом.

**15.6** [власник, sudo] Оновити правило LAN (файл `docker-lan-egress` з репо server-shell
скопіювати на сервер у `~/hardening/files/`):

```sh
sudo install -m 755 ~/hardening/files/docker-lan-egress /usr/local/sbin/docker-lan-egress && sudo systemctl restart docker-lan-egress
```

Перевірка: `sudo iptables -S DOCKER-USER | grep mc-net` — DROP для 192.168/16, 10/8,
100.64/10, 169.254/16; з контейнера
`docker exec minecraft-minecraft-1 bash -c 'timeout 3 bash -c "</dev/tcp/192.168.0.1/80"'`
→ помилка або тайм-аут; гравці з LAN і Tailscale заходять як раніше.

**15.7 Відкат** (лише за потреби):

1. Зупинити контейнер і повернути файли, які змінили образ та інсталятор:

```sh
cd ~/server-dashboard/deploy/minecraft && docker compose stop
cd ~/minecraft-culture/allthemods
cp server.properties.pre-docker server.properties
cp user_jvm_args.txt.pre-docker user_jvm_args.txt
cp run.sh.pre-docker run.sh
mv libraries libraries.docker && cp -a libraries.pre-docker libraries
```

2. Лише якщо пошкоджено світ — **до** запуску `./run.sh`, поки сервер стоїть. Пошкоджений світ
   не видаляти, а відсунути вбік, і повернути копію:

```sh
cd ~/minecraft-culture/allthemods
mv world world.damaged-$(date +%Y%m%d-%H%M)
cp -a ~/backups/world-pre-docker-20261209 world
du -sh world ~/backups/world-pre-docker-20261209   # однаково
```

Гра відкриє світ у стані на момент кроку 15.2.

3. Запустити як раніше:

```sh
cd ~/minecraft-culture/allthemods && ./run.sh    # як раніше (tmux/screen)
```

**15.8** Видалити `~/backups/world-pre-docker-20261209` — лише коли власник скаже, що все
гаразд. Тоді ж можна прибрати `libraries.pre-docker` і `libraries.docker` (є, якщо робили
відкат 15.7).
