# Steam Calendar

Next.js 16 приложение для просмотра будущих Steam-релизов, вишлиста и приватного Google Calendar feed через `.ics`.

## Экспорт `.ics`

`/calendar/ics` отдаёт all-day события только для игр с точно известной датой выхода (год, месяц и день). Игры без даты (TBD) и игры с известным только годом (year-only) в `.ics` не добавляются; они остаются только в веб-интерфейсе в секциях TBD и year-only.

## Виджет Steam Calendar для Homepage

`GET /api/home` отдаёт JSON со статистикой для дашбордов (например, [gethomepage.dev](https://gethomepage.dev)):

```json
{
  "releasesThisMonth": 7,
  "nextRelease": { "name": "Example Game", "date": "2026-12-15" },
  "daysUntilNextRelease": 6,
  "wishlistUnreleased": 42
}
```

- `releasesThisMonth` — релизы с точной датой в текущем месяце;
- `nextRelease` / `daysUntilNextRelease` — ближайший релиз и дней до него (`null`, если ближайшего нет);
- `wishlistUnreleased` — не вышедшие игры из вишлиста.

Авторизация — Bearer-токен, один на пользователя. Токен создаётся на странице «Настройки» (блок «Токен Homepage API») и хранится в SQLite зашифрованным; «Перегенерировать» заменяет старый токен, «Удалить» отзывает его.

Пример `services.yaml` для Homepage:

```yaml
- Steam Calendar:
    icon: steam-search.png
    href: http://192.168.1.112:13000
    description: Релизы Steam
    widget:
      type: customapi
      url: http://192.168.1.112:13000/api/home
      method: GET
      headers:
        Authorization: "Bearer ВАШ_ТОКЕН"
```

Замените `http://192.168.1.112:13000` на адрес вашего экземпляра приложения и подставьте токен из настроек. Homepage ходит по URL сам (server-to-server), поэтому CORS не нужен.

## Мост для Google Calendar

Google Calendar не читает фиды с локальных адресов, поэтому в приложении есть «мост» — небольшой сервис-релей, который отдаёт `.ics`-фид по публичному HTTPS.

- Мост — отдельный Node 24 сервис (`bridge/`, ноль зависимостей): хранит последний `.ics` на токен в SQLite, отдаёт его по `GET /f/<token>`, принимает обновления через `POST /ingest` по Bearer-ключу.
- Приложение пушит фид в мост при изменении календарных данных (`lib/calendar-bridge.ts`): создание ссылки, ручные даты, обновление вишлиста.
- Деплой полностью автоматический из меню подписки на странице календаря: нужны домен, направленный на сервер, и SSH-доступ (хост, порт, пользователь, приватный ключ). Приложение по SSH пишет `compose.yml` и `Caddyfile`, выполняет `docker compose pull && up -d` и ждёт `/healthz` по HTTPS.
- Образ публикуется в GHCR как `ghcr.io/<repository-owner>/steam-calendar-bridge` (job `docker-bridge` в релизном workflow). Дефолты переопределяются env `BRIDGE_IMAGE_REPO` и `BRIDGE_IMAGE_TAG`. В образ зашивается версия приложения (build arg `BRIDGE_VERSION`), и `/healthz` её отдаёт.
- Если реестр недоступен или образ в нём устарел (версия моста ниже версии приложения), деплой автоматически падает обратно на локальную сборку: приложение по sftp загружает исходники моста (`bridge/`) в `<remoteDir>/src` и выполняет `docker compose build` на сервере (образ `steam-calendar-bridge:local-<версия>`). В форме деплоя и в форме «Переразвернуть» есть чекбокс «Собрать локально из исходников приложения» для принудительного локального деплоя.
- Caddy в контейнере сам получает сертификат Let's Encrypt для домена (профиль `tls` в `bridge/compose.yml`; нужны открытые порты 80/443 и Docker с Compose на сервере).
- Приватный ключ SSH и ingest-ключ моста хранятся в SQLite зашифрованными (`bridge_deployments`); ключ хоста сервера проверяется по TOFU — при его изменении деплой блокируется.
- «Отключить» выполняет `docker compose down --remove-orphans` и удаляет запись из приложения; remote volume сохраняется, чтобы не исчерпать лимиты Let's Encrypt при повторном деплое.
- Статус подключения к мосту показывается в модалке подписки: страница календаря проверяет `/healthz` моста (`checkBridgeHealth` в `lib/calendar-bridge.ts`, таймаут 2.5 с, кэш 30 с) и рисует цветную точку — «подключено» / «недоступно» / «неизвестно». В статус-поповере также показывается версия моста; если образ устарел — янтарное предупреждение «устарела — переразверните для обновления».
- Мост фиксирует время получений фида (`last_fetched_at`, а для Google-ботов — `last_google_fetched_at`, определение по User-Agent) и отдаёт их через `GET /ingest/stats` под Bearer-ключом. Приложение (`fetchBridgeFeedStats` в `lib/calendar-bridge.ts`, кэш 30 с) показывает в статус-поповере строку «Синхронизация Google» рядом с «последней синхронизацией». На мостах со старым образом вместо даты — «неизвестно»: нужен переразвернуть мост на новом образе.
- Повторный деплой, пока первый ещё выполняется, отклоняется статусом `deploy_in_progress` (защита `activeDeploys` в `app/actions/bridge.ts`).
- Мост отвечает и на `HEAD`-запросы к `/healthz` и `/f/<token>`; в журнал запросов пишутся IP клиента и User-Agent.
- Тесты моста: `npm run test:bridge` (они же включены в `npm run check`).

Подробности — в `bridge/README.md`.

## Подписка на календарь

Кнопка «Calendar subscription» в правом верхнем углу страницы календаря открывает модалку подписки:

- Все кнопки модалки (создать/отозвать ссылку, «Подписка .ics», «Экспорт .ics», «Подписаться (webcal)», «Подписаться в Google Calendar») сделаны одного размера с переключателем вида календаря.
- Ссылка с токеном в модалке не показывается — только управление подпиской.
- «Подписаться в Google Calendar» появляется, только если фид уже отправлен в мост; импорт идёт через `webcal://`-адрес фида (`webcalFeedUrl` в `lib/calendar-feed-link.ts`).
- «Подписаться (webcal)» открывает фид по схеме `webcal://` — системный календарь оформляет автоматическую подписку с обновлениями.
- Журнал деплоя моста показывается только сразу после действия с мостом (деплой, переразвёртывание, синхронизация, отключение) и исчезает при закрытии модалки.
- Кнопки «Синхронизировать сейчас», «Переразвернуть» и «Задеплоить мост» во время выполнения серверного действия блокируются и показывают крутящийся спиннер (`PendingSubmitButton`, `BridgeDeploySubmitButton`).

## Оформление календаря

- Если в настройках включён экспериментальный фон, обложка игры месяца размывается и служит фоном страницы, а сетка календаря становится на 20% прозрачной — фон проступает сквозь ячейки.
- Сетка календаря скруглена по всем четырём углам: радиус применён и к угловым ячейкам, иначе их непрозрачные фоны перекрывали скругление контейнера.

## Подготовка локальной разработки

Зависимости не коммитятся в git. Для локальной разработки без Docker установите их скриптом:

```bash
bash scripts/install.sh
# или
npm run install:local
```

Скрипт:

1. Устанавливает зависимости из `package.json` и `package-lock.json` через `npm ci`.
2. Создаёт `.env.local` из `.env.example`, если `.env.local` ещё нет.
3. Создаёт локальную директорию `data/` для SQLite.

После этого можно запускать dev-сервер, проверки или локальный production-режим:

```bash
npm run dev:local
npm run check
npm run start:local
```

Docker-сборка устанавливает зависимости самостоятельно внутри `Dockerfile` через `npm ci`, поэтому локальные `node_modules` для сборки контейнера не нужны.

## Скрипты

### `scripts/install.sh`

Устанавливает зависимости для локальной разработки и создаёт базовые локальные файлы/папки.

```bash
bash scripts/install.sh
# или
npm run install:local
```

### `scripts/dev.sh`

Запускает локальный dev-сервер Next.js.

```bash
bash scripts/dev.sh
# или
npm run dev:local
```

По умолчанию:

```bash
HOSTNAME=0.0.0.0
PORT=3000
```

Пример:

```bash
HOSTNAME=127.0.0.1 PORT=3001 bash scripts/dev.sh
```

### `scripts/check.sh`

Запускает базовые проверки проекта:

```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

Команда:

```bash
bash scripts/check.sh
# или
npm run check
```

### `scripts/start.sh`

Запускает локальную production-версию через standalone Next.js server.

Скрипт:

1. Выполняет `npm run build` при каждом запуске, чтобы локальная production-проверка не использовала устаревший standalone-артефакт.
2. Удаляет старые копии `public/` и `.next/static/` внутри standalone-артефакта и копирует свежие production static assets.
3. Запускает `node .next/standalone/server.js`.

Команда:

```bash
bash scripts/start.sh
# или
npm run start:local
```

По умолчанию:

```bash
HOSTNAME=0.0.0.0
PORT=3000
DB_SQLITE_PATH=$PWD/data/steam-calendar.sqlite
```

Пример:

```bash
PORT=3001 bash scripts/start.sh
```

### `scripts/docker-build.sh`

Собирает Docker-образ релизной версии приложения.

```bash
bash scripts/docker-build.sh
# или
npm run docker:build
```

По умолчанию создаёт image:

```bash
steam-calendar:latest
```

Пример с другим именем:

```bash
IMAGE=ghcr.io/yourname/steam-calendar:latest bash scripts/docker-build.sh
```

### `scripts/docker-run.sh`

Запускает собранный Docker-контейнер с сохранением SQLite-данных в volume.

`SESSION_PASSWORD` теперь опционален. Если его не указать, `ENTRYPOINT` контейнера сгенерирует session secret и derived encryption key на старте и сохранит session secret в SQLite внутри смонтированного volume `/app/data`. Логи контейнера и `server.js` пишутся в stdout. Приложение по умолчанию пишет debug-сообщения в stdout контейнера через `APP_DEBUG=1`.

Простейший запуск:

```bash
bash scripts/docker-run.sh
# или
npm run docker:run
```

Если хочется задать секрет явно:

```bash
SESSION_PASSWORD="replace-with-long-random-string" bash scripts/docker-run.sh
# или
SESSION_PASSWORD="replace-with-long-random-string" npm run docker:run
```

По умолчанию:

```bash
IMAGE=steam-calendar:latest
PORT=3000
VOLUME=steam-calendar-data
AUTH_BASE_URL=http://localhost:3000
DB_SQLITE_PATH=/app/data/steam-calendar.sqlite
```

Пример:

```bash
IMAGE=steam-calendar:latest \
PORT=8080 \
VOLUME=steam-calendar-data \
SESSION_PASSWORD="replace-with-long-random-string" \
AUTH_BASE_URL="http://localhost:8080" \
bash scripts/docker-run.sh
```

`docker-run.sh` не сохраняет секреты в файл и не прокидывает их автоматически из `.env.local`. Явные переменные, которые вы передаёте, нужно указывать при запуске.

### Docker Compose

В репозитории есть `docker-compose.yml` для релизного standalone-сервера. Он использует `build.context: .`, передает `STEAM_CALENDAR_VERSION` в build args и runtime environment и монтирует локальную папку `./data` в контейнер как `/app/data`, чтобы SQLite-файл был виден на хосте.

Запуск с локальным портом `5000` (host port задаётся `PORT`, внутри контейнера приложение слушает `3000`):

```bash
docker compose up --build
# или
npm run docker:compose
```

Остановка:

```bash
docker compose down
# или
npm run docker:compose:down
```

Просмотр логов:

```bash
docker compose logs -f app
# или
npm run docker:compose:logs
```

После layout/CSS изменений используйте `docker compose up --build` или `npm run docker:compose`, затем сделайте hard refresh в браузере (`Ctrl+Shift+R` / `Cmd+Shift+R`), чтобы не оставить старый кэшированный CSS.

Общий масштаб интерфейса задаётся переменной `--ui-scale` в `app/globals.css`; по умолчанию `1.25`. Календарь и список релизов при этом не растягиваются на всю ширину окна, а ограничены масштабируемыми лимитами.

Карточки без точной даты релиза (TBD и year-only) масштабируются отдельно через `--tbd-column-width`, `--compact-card-height`, `--compact-image-height` и общий множитель `--compact-grid-scale` (по умолчанию `0.8`) в `app/globals.css`.

Пример с другим портом и необязательными переменными:

```bash
PORT=8080 \
STEAM_CALENDAR_VERSION="1.2.3" \
AUTH_BASE_URL="http://localhost:8080" \
SESSION_PASSWORD="replace-with-long-random-string" \
DB_ENCRYPTION_KEY="optional-32-byte-hex" \
STEAM_API_KEY="optional" \
docker compose up --build --detach
```

Если переменные не заданы, compose прокидывает пустые значения для optional-переменных, а приложение обрабатывает их как отсутствие настройки. `SESSION_PASSWORD` при пустом/отсутствующем значении не нужен: секрет сгенерируется и сохранится в `/app/data/steam-calendar.sqlite`.

Compose использует bind mount `./data:/app/data`. Контейнер запускается под контейнерным пользователем `node` из `Dockerfile`; отдельный root `entrypoint` в compose больше не нужен. Ключи подготавливает `ENTRYPOINT` из образа: `docker/entrypoint.mjs` открывает `DB_SQLITE_PATH`, создаёт SQLite-схему, сохраняет `app_settings.session_secret` и передаёт `server.js` производный `DB_ENCRYPTION_KEY`, если он не задан явно. Для Linux bind mount каталог `./data` должен быть доступен на запись контейнерному пользователю `node`, обычно uid/gid `1000`; если это не так, подготовьте права на хосте заранее или используйте named volume.

Логи приложения пишутся в stdout контейнера: entrypoint сам пишет служебные сообщения в stdout, а stdout/stderr процесса `server.js` перенаправляются в stdout контейнера.

Пример подготовки bind-mounted каталога на Linux:

```bash
mkdir -p data
chown 1000:1000 data
chmod 0755 data
```

## Desktop-сборки

Собрать все уже поддерживаемые desktop-платформы одной командой:

```bash
bash desktop/build.sh
# или
npm run build:all
```

Собрать только Linux-артефакты в `./out/linux`:

```bash
bash desktop/build.sh linux
# или
npm run build:linux
```

Ожидаемые файлы:

```text
out/linux/steam-calendar_<version>_amd64.deb
out/linux/steam-calendar-<version>-1.x86_64.rpm
out/linux/steam-calendar_<version>_amd64.AppImage
out/linux/steam-calendar-<version>-1-x86_64.pkg.tar.zst
```

Собрать только Windows installer в `./out/windows`:

```bash
bash desktop/build.sh windows
# или
npm run build:windows
```

Ожидаемый файл:

```text
out/windows/steam-calendar_<version>_x64-setup.exe
```

Windows installer получается как NSIS setup `.exe`; он не подписан и содержит `steam-calendar-desktop.exe`, `steam-calendar-node.exe` и uninstaller.

## Сборка релизного Docker-контейнера

### Вариант 1: через скрипт

```bash
npm run docker:build
```

или напрямую:

```bash
bash scripts/docker-build.sh
```

или через Docker без обёртки:

```bash
docker build --tag steam-calendar:latest .
```

После сборки запустить контейнер:

```bash
npm run docker:run
```

или с явным секретом:

```bash
SESSION_PASSWORD="replace-with-long-random-string" \
AUTH_BASE_URL="http://localhost:3000" \
npm run docker:run
```

### Вариант 2: без скрипта

Собрать image:

```bash
docker build --tag steam-calendar:latest .
```

Запустить:

```bash
docker run --rm \
  --publish 3000:3000 \
  --env AUTH_BASE_URL="http://localhost:3000" \
  --env DB_SQLITE_PATH=/app/data/steam-calendar.sqlite \
  --volume steam-calendar-data:/app/data \
  steam-calendar:latest
```

### Вариант 3: GitHub Actions релиз desktop-пакетов и container image по тегу на main

Workflow `.github/workflows/release.yml` называется `Release desktop packages and container image from main tag` и запускается автоматически при создании тега `v*` через `git push` или вручную в GitHub. Workflow проверяет, что коммит тега достижим из ветки `main`; тег вне `main` завершает сборку ошибкой. Дополнительно можно запустить workflow вручную через Actions `Run workflow` и указать существующий `tag`.

Workflow делает проверки `npm ci && npm run check`, затем собирает production container image, публикует его в GHCR, собирает desktop-артефакты через matrix `linux` и `windows`, скачивает desktop artifacts из Actions artifacts и создает или обновляет GitHub release с тем же тегом. `permissions` содержит `contents: write` и `packages: write`.

Для релиза достаточно создать тег вида `v1.2.3` или `v1.2.3-beta.1` на коммите из `main` через `git push` или вручную в GitHub. Workflow использует имя тега как версию релиза; версия без `v` передается desktop build/export scripts, container build args и container runtime environment.

Версия в шапке приложения берется не из жесткого значения в UI, а из `STEAM_CALENDAR_VERSION`, `APP_VERSION`, `VERSION_INPUT`, `VERSION`, GitHub tag environment, nearest local git tag и fallback `package.json`. Для контейнера workflow передает версию в `STEAM_CALENDAR_VERSION` как build arg и runtime env, чтобы собранная версия совпадала с тегом релиза.

Container image публикуется в `ghcr.io/<repository-owner>/steam-calendar` для `linux/amd64` и `linux/arm64`. Для non-pre-release версий workflow добавляет `latest`. Workflow использует встроенный Actions secret `secrets.GITHUB_TOKEN` и `github.actor`; внешние PAT или `GHCR_TOKEN` не требуются. GitHub может автоматически связать GHCR-пакет с репозиторием и показать его в разделе Packages главной страницы репозитория.

Job `docker-bridge` дополнительно собирает образ моста Google Calendar из `bridge/Dockerfile` (context `bridge/`) и публикует его в `ghcr.io/<repository-owner>/steam-calendar-bridge` с той же схемой тегов; теги образа моста добавляются в release notes и summary.

Desktop-артефакты собираются matrix-задачей через `desktop/build.sh`, который вызывает Docker-скрипты в `desktop/scripts/`:

- `linux`: одна задача собирает все Linux-пакеты в `out/linux` — `.deb` для Debian/Ubuntu, `.rpm` для RHEL/Fedora, universal AppImage и `.pkg.tar.zst` для Arch Linux;
- `windows`: отдельная задача собирает NSIS setup `.exe` в `out/windows`.

Desktop builder images собираются локально внутри matrix-задачи и не публикуются в registry.

GitHub release содержит desktop packages как release assets и текстовую секцию с GHCR image tags. Если релиз с таким тегом уже существует, assets обновляются с `--clobber`, а title и notes перезаписываются. Если версия содержит `-`, GitHub release автоматически помечается как pre-release.

## Логи

Все debug-сообщения приложения пишутся в stdout контейнера. В Docker-образе и Compose по умолчанию включён `APP_DEBUG=1`, поэтому серверные route handlers, server actions, Next.js pages, Steam/wishlist/upcoming helpers, SQLite и auth/session ошибки логируются в stdout контейнера через `lib/debug.ts`.

Debug-логи автоматически скрывают типичные секреты и чувствительные параметры: Steam API keys, `SESSION_PASSWORD`, `DB_ENCRYPTION_KEY`, cipher-значения, cookies, authorization headers и URL с query secrets. В production-проверках `NODE_ENV=test` debug по умолчанию выключен, если `APP_DEBUG` явно не задан.

Для локального запуска debug можно выключить явно:

```bash
APP_DEBUG=0 npm run start:local
APP_DEBUG=false npm run dev:local
```

Для контейнера с Compose:

```bash
APP_DEBUG=0 docker compose --profile web up --build
APP_DEBUG=false docker compose --profile web up --build
```

## Переменные окружения для Docker

### `SESSION_PASSWORD`

Теперь опционален для Docker-запуска.

Если `SESSION_PASSWORD` не задан, приложение сгенерирует случайный session secret при первом входе и сохранит его в SQLite как `app_settings.session_secret`. Он нужен для подписи legacy session cookies и для вывода encryption key для зашифрованных настроек пользователя.

Чтобы секрет выживал при перезапуске контейнера, нужно сохранять SQLite-файл, то есть монтировать `/app/data` как named volume или host path. Если volume потерян или удалён, приложение сгенерирует новый секрет, а старые session cookies и зашифрованные сохранённые API-ключи станут неработоспособны.

Явный `SESSION_PASSWORD` полезен, если вы хотите один и тот же секрет между несколькими экземплярами приложения или управлять секретом через orchestrator/secret manager.

### `AUTH_BASE_URL`

Базовый URL приложения вида `scheme://host[:port]`, например:

```bash
AUTH_BASE_URL="http://localhost:3000"
AUTH_BASE_URL="https://calendar.example.com"
```

Нужен для Steam OpenID `return_to` / `realm`. **Обязателен в production**: без него приложение отказывается строить origin из request headers (fail fast) — заголовки `Host` / `X-Forwarded-Host` там не доверяются, иначе return_to можно подменить чужим origin. В development необязателен: origin выводится из `Host` / `X-Forwarded-Host` / `X-Forwarded-Proto`.

Указывайте **внешний** origin так, как его видит браузер пользователя: опубликованные host и порт, а не внутренний порт контейнера (`3000`). В `docker-compose.yml` значение по умолчанию выводится из host port: `http://localhost:${PORT:-5000}` — при смене `PORT` `AUTH_BASE_URL` следует за ним автоматически. За публичным доменом или reverse proxy укажите публичный `https`-origin явно.

### `COOKIE_SECURE`

Опционально. Управление флагом `Secure` для session cookie.

Если `AUTH_BASE_URL` начинается с `http://` (например `http://192.168.189.126:5000`), приложение теперь автоматически ставит session cookie без `Secure`, чтобы браузер не отбрасывал cookie на HTTP и не возникал loop после Steam-логина. Если приложение доступно через HTTPS, cookie ставится с `Secure`.

Явный override:

```bash
COOKIE_SECURE=0 docker compose --profile web up --build
COOKIE_SECURE=false docker compose --profile web up --build
```

```bash
COOKIE_SECURE=1 docker compose --profile web up --build
COOKIE_SECURE=true docker compose --profile web up --build
```

Если reverse proxy терминирует TLS, но контейнер получает HTTP, можно указать `COOKIE_SECURE=1` и/или передавать корректный `X-Forwarded-Proto: https`.

### Перетаскивание карточек в десктопной сборке (Tauri)

Перенос карточки на день календаря — это HTML5 drag & drop внутри страницы. В Tauri 2 по умолчанию включён нативный обработчик системного перетаскивания файлов (`dragDropEnabled: true`), и он перехватывает drag-события у webview. Из-за этого карточки могут «цепляться», но события `drop`/`dragend` до страницы не доходят.

Поэтому в `desktop/src-tauri/tauri.conf.json` у окна стоит:

```json
"dragDropEnabled": false
```

Тогда перетаскивание полностью обрабатывает webview и работает так же, как в браузере: перенос на день задаёт дату релиза, перенос за пределы сетки снимает её. Перетаскивание файлов из системы в окно приложения при этом отключается, но приложению оно не нужно.

Если карточки перестанут перетаскиваться в десктопной сборке — проверяйте в первую очередь эту настройку.

### Early Access через Steam GetItems

Ранний доступ проверяется через `IStoreBrowseService/GetItems` в `api.steampowered.com`: он не требует ключа, принимает до 250 appid за запрос и отдаёт признак `release.is_early_access`, даты выхода и тип объекта. Вся библиотека из ~1300 игр проверяется за несколько секунд и кэшируется на сутки.

### `STEAM_STORE_RATE_LIMIT_*`

Ограничитель запросов к `store.steampowered.com` (`appdetails`). Работает в скользящем окне с минимальным интервалом между запросами. Значения по умолчанию рассчитаны так, чтобы холодная загрузка календаря укладывалась примерно в 10–15 секунд.

| Переменная | По умолчанию | Смысл |
|---|---|---|
| `STEAM_STORE_RATE_LIMIT_MAX_REQUESTS` | `300` | запросов за окно, `0` отключает ограничитель |
| `STEAM_STORE_RATE_LIMIT_WINDOW_MS` | `300000` | размер окна |
| `STEAM_STORE_RATE_LIMIT_MIN_INTERVAL_MS` | `200` | пауза между запросами |
| `STEAM_STORE_RATE_LIMIT_COOLDOWN_MS` | `300000` | пауза после ответа `403`/`429` |
| `STEAM_STORE_RATE_LIMIT_MAX_WAIT_MS` | `15000` | сколько запрос может ждать очередь |

### `DB_SQLITE_PATH`

Путь к SQLite-базе приложения. В Docker по умолчанию:

```bash
DB_SQLITE_PATH=/app/data/steam-calendar.sqlite
```

Эта база хранит cache, users, sessions, user settings, calendar feeds и app secrets. Поэтому `/app/data` монтируется как Docker volume.

### `VOLUME`

Переменная для `scripts/docker-run.sh`. Имя Docker volume для `/app/data`.

```bash
VOLUME=steam-calendar-data
```

Можно использовать absolute host path вместо named volume:

```bash
docker run --rm \
  --publish 3000:3000 \
  --env DB_SQLITE_PATH=/app/data/steam-calendar.sqlite \
  --volume /absolute/path/steam-calendar-data:/app/data \
  steam-calendar:latest
```

### `IMAGE`

Переменная для `scripts/docker-build.sh` и `scripts/docker-run.sh`. Имя и тег image.

GitHub Actions release workflow публикует production image в `ghcr.io/<repository-owner>/steam-calendar` через встроенный `secrets.GITHUB_TOKEN` без внешних ключей; локальные скрипты по умолчанию используют `steam-calendar:latest`.

```bash
IMAGE=steam-calendar:latest
IMAGE=ghcr.io/yourname/steam-calendar:latest
```

### `PORT`

Переменная для `scripts/dev.sh`, `scripts/start.sh`, `scripts/docker-run.sh` и `docker-compose.yml`.

В Docker это host port. Container внутри себя слушает `3000`. В `docker-compose.yml` host port по умолчанию `5000` (`"${PORT:-5000}:3000"`).

Опубликованный порт передаётся в контейнер как `PUBLIC_PORT` (`docker-compose.yml` и `scripts/docker-run.sh`). Если у `AUTH_BASE_URL` задан явный порт и он не совпадает с `PUBLIC_PORT`, entrypoint пишет предупреждение в stdout контейнера (видно через `docker logs`) — это типовая причина логина-лупа после Steam-авторизации.

```bash
PORT=8080 bash scripts/docker-run.sh
```

### `DB_ENCRYPTION_KEY`

Опционально. 64-hex AES-256-GCM key для шифрования сохранённых API-ключей в SQLite.

Если не задан, приложение выводит key из `SESSION_PASSWORD` или session secret.

### `STEAM_API_KEY`

Опционально. Глобальный Steam Web API key. Обычно ключ лучше вводить пользователю в `/settings`, чтобы приложение хранило его как user setting, а не в env.

### `APP_DEBUG`

Опционально. В Docker image и Compose по умолчанию `APP_DEBUG=1`.

Значения `0` и `false` выключают debug-логи приложения в stdout. Если `APP_DEBUG` не задан локально и `NODE_ENV` не равен `test`, debug включён.

## Что делает Docker-образ

`Dockerfile` собирает минимальный production runtime:

- устанавливает зависимости в builder-stage;
- выполняет `npm run build`;
- копирует standalone `server.js`, `.next`, `public`, `node_modules` и `package.json`;
- использует `node:24-alpine`;
- запускает приложение как user `node`;
- слушает порт `3000` внутри контейнера.

Docker runtime по умолчанию использует:

```bash
STEAM_CALENDAR_VERSION=<build arg from release tag>
HOSTNAME=0.0.0.0
PORT=3000
NODE_ENV=production
APP_DEBUG=1
DB_SQLITE_PATH=/app/data/steam-calendar.sqlite
```

## Кратко для релиза

```bash
npm run check
npm run docker:build
npm run docker:run
```

Сгенерированный session secret переживёт перезапуск контейнера, пока сохранён volume с `/app/data`.
