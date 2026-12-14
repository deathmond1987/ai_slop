# plan.md — журнал работы: обновление всех зависимостей (2026-12-10)

Полный хронологический лог рассуждений и действий по задаче «обновить всё до последних версий, написать итог, проверить Playwright-ом, что ничего не изменилось». Репо: `/workspace/ai_slop` (Steam-календарь: Next.js 16 web + Tauri desktop + Node bridge).

---

## 0. Исходные условия и директивы

- Ветка `main`, prod-контейнер `ai_slop-app-1` на :5000 (старый образ `steam-calendar:latest`, живая сессия `steam_id 76561198015461483`).
- Директивы: **ничего не коммитить** (позже пользователь явно попросил ветку+коммит, затем push); не трогать prod и живую сессию; отчёт вести в файле; пушить только через `git -c credential.helper='!gh auth git-credential' push …` (gh залогинен как `deathmond1987`).
- Историческая проблема: **невозможно было обновиться до последних версий** — два блокировавшихся пакета: `typescript` 7.0.2 (peer-конфликт с eslint-конвейером) и `css-what`/`css-select` (диапазоны cheerio). Пользователь просил «попробовать» обновить всё — повторил попытки, задокументировал результат.

## 1. Этап 1–2: npm-обновления (выполнены ранее в сессии)

- Этап 1 (безопасные): next 16.4.5→**16.5.1**, eslint-config-next →**16.5.1**, tailwindcss/@tailwindcss/turbopack →**4.3.5**, @types/node →**26.6.12**, @types/react →**19.3.3**, iron-session →**9.1.1**, @tauri-apps/cli →**2.13.0**, playwright →**1.65.2**.
- Этап 2 (мажорные, проверенные): undici ^7→**8.14.1**, eslint ^9→**10.16.0**.
- Транзитивные/ручные правки: `cross-spawn` 7.0.6→**7.1.2** (критическая GHSA); override `@typescript-eslint/typescript-estree → minimatch` **11.0.12** (старый пин попал в уязвимый диапазон); `tests/auth-render.test.mjs`: fallback-путь chromium 1248→**1255** (ревизия playwright 1.65.2).
- Результат: `npm run check` exit 0 (360/360 + bridge 40/40), audit 12→**4 moderate**.
- `AGENTS.md` изменился **самим next 16.5.1** (автогенерируемый блок `nextjs-agent-upgrade`) — не ручная правка.

## 2. Блокеры (проверены экспериментально)

### TypeScript 7.0.2 — обновиться нельзя
- `eslint-config-next@16.5.1` (latest) peer: `typescript >=4.8.4 <6.1.0` → ERESOLVE.
- Проверил canary `eslint-config-next@16.6.0-canary.11` — peer **тот же** `<6.1.0`; `typescript-eslint@8.75.0` (latest) — **тот же** peer.
- Эксперимент: поставил typescript@7.0.2 через `--legacy-peer-deps`: сам `tsc --noEmit` прошёл (exit 0), **но** eslint-конвейер сломался (`eslint-config-next` не загружается — stack trace при require; в редакторе пропали lib-типы: «Cannot find name 'Date'/'Record'/'Math'»). TS 7 — нативный Go-порт, API, который ждут typescript-eslint/ECN, пока иной.
- Решение: **откат на 6.0.3** (`npm install -D typescript@6.0.3`), проверки зелёные (360/360, lint exit 0, полный `npm run check` exit 0).

### css-what/css-select — обновиться нельзя
- Цепочка: `cheerio 1.2.0` (latest) → `cheerio-select 2.1.0` (latest) → `css-select ^5.1.0` / `css-what ^6.1.0`.
- Latest `css-select 7.0.0` / `css-what 8.1.0` несовместимы с диапазонами cheerio-select (смена API).
- `npm audit fix --force` предложил бы даунгрейд cheerio до 0.22.0 — неприемлемо. Осталось **4 moderate** (риск невысок: парсится HTML с серверов Steam). Рекомендация: мониторить cheerio.

## 3. Аудит CI/CD-логов релиза v1.2.10

- Run `48624668974` (тег на `de8bd74`) и run `48624836579` (тег перенесён на `bb12e8b`) — оба **completed success**, все 7 джобов ✓; наборы ворнингов идентичны (54 уникальных нормализованных строки, diff пустой).
- Инвентарь ворнингов и решения:
  - **Решено обновлением**: `deprecated eslint@9.39.5` (×4 джоба); `6 vulnerabilities` в `npm ci` → 4 moderate.
  - **Actionable**: install-scripts `ssh2@1.17.0`/`cpu-features@0.0.10` (одобрено — см. §6); 5 yanked-крейтов в Cargo.lock (закрыты cargo update — §6); «No build cache found» (инфо); unsigned Windows-инсталлятор (by design — SmartScreen; опция `sign_command` при появлении сертификата).
  - **Шум**: Tauri «Cross-platform compilation is experimental» (норма для cargo-xwin); rustc 5202 OUTPUTCHARSET; lld-link LNK4099 + ~120 строк «failed to load reference libcmt/libvcruntime.amd64.pdb» (в xwin-SDK нет MSVC PDB, на релиз-бинарники не влияет); clang-cl compiler-family fallback ×4; DEP0005 Buffer() внутри actions/download-artifact@v8; git-hint master/main; pacman/makepkg-шум.
  - Ответ дан пользователю по.windows-джобу отдельно (критичного не было).

## 4. Проверка на Node 26 (ранний этап)

- Локально node v26.13.1 — полный `npm run check` зелёный.
- Временный образ с базой `node:26-alpine` (Dockerfile-вариант в /tmp, файлы репо не менялись): внутри **v26.15.0**; build ✅; smoke на :5001: `/api/health` 200, `/` 200, `/calendar` 200, `/settings` 307 (редирект на авторизацию — норма), логи чистые.
- Вывод: миграция на 26 нетребовательна; позже выполнена по решению пользователя (§6).

## 5. Отчёт `docs/dependency-update-report.md`

- Создан и вёл по ходу: разделы 1–8 (обновлено, проверки, файлы, оставшиеся проблемы, CI-аудит, Node 26, полная инвентаризация пакетов: npm/bridge/Actions/Docker/Cargo).
- Инвентаризация: bridge — ноль зависимостей; все GitHub Actions уже на свежих мажорах (checkout@v7.0.1, setup-node@v7.2.0, upload-artifact@v7.0.2, download-artifact@v8.0.2, setup-buildx@v4.4.1, login@v4.8.0, metadata@v6.2.0, build-push@v7.4.0).

## 6. Финальный этап: «обновить всё до последних версий» + итог

Решения пользователя (вопрос-тул): полный `cargo update` + локальная верификация; миграция всего на node 26; одобрить install-scripts.

### 6.1 install-scripts
- `npm install-scripts approve ssh2 cpu-features` → Approved ssh2@1.17.0, cpu-features@0.0.10; `npm install-scripts ls` → «No packages with unreviewed install scripts».
- Проверил `node_modules/ssh2/install.js`: пробует node-gyp rebuild опциональной crypto-сборки, при провале — log + **exit 0** → в alpine без toolchain npm ci не ломается (cpu-features — optional). Подтверждено сборкой образа (§6.4).

### 6.2 Cargo: полный `cargo update` + верификация `cargo check`
- Применил полный `cargo update` в `desktop/src-tauri`: lock +474/−668 строк, 159 пакетов по dry-run: tauri 2.12.5→**2.13.0**, webkit2gtk 2.0.2→**3.1.0**, soup3→**0.9.0**, wry→**0.58.2**, serde/serde_core/serde_derive→**1.0.230**, serde_json→1.0.157, pin-project-lite→**0.2.19**, sha2→**0.11.3** — все **5 yanked-крейтов закрыты**.
- Верификация `cargo check` (главный риск — совместимость webkit2gtk crate 3.1 с системным `libwebkit2gtk-4.1-dev` из `desktop/Dockerfile.linux`), три попытки:
  1. `docker run` с bind-mount `-v /workspace/ai_slop:/w` — **«could not find Cargo.toml»**: bind-mount'ы на этот путь у демона не сработали (см. §10 «особенности среды»).
  2. `tar | docker build -f /tmp/Dockerfile.cargocheck -` — **«failed to read dockerfile»**: BuildKit-демон не видит /tmp shell- FS → перенёс Dockerfile **внутрь контекста** (`-f Dockerfile.cargocheck` относительное).
  3. Контекст из `desktop/src-tauri` без `binaries/` и `.build` — build.rs (tauri-build) упал: `resource path 'binaries/steam-calendar-node-x86_64-unknown-linux-gnu' doesn't exist`, затем `'../.build/app' doesn't exist` — это **ресурсы приложения, не зависимости**. Собрал staging-контекст `/tmp/ccctx2` (Cargo-файлы + src/gen/capabilities/icons + web/ + sidecar-бинарник + `.build/app` 48M) → **cargo check exit 0** ✅ (образ `steam-calendar-cargocheck` собран, после верификации удалён).
- Вывод: webkit2gtk 3.1.0 / soup3 0.9.0 / wry 0.58.2 / tauri 2.13.0 **компилируются с системными 4.1-библиотеками**; правка системных пакетов в Dockerfile.linux не нужна.

### 6.3 Миграция Node 24→26 (файлы)
- `Dockerfile` ×3 стадии: `node:24-alpine` → `node:26-alpine`; `bridge/Dockerfile`: → `node:26-alpine`; `desktop/Dockerfile.base`: `node:24-bookworm` → `node:26-bookworm`; `.github/workflows/release.yml`: setup-node `24` → `26`.

### 6.4 Финальные сборки и проверки
- Root-образ `steam-calendar:update-check-node26` (build-arg 1.2.10): ✅ exit 0 — npm ci в alpine с approved-скриптами прошёл; внутри node **v26.15.0**; smoke на :5001: `/api/health` 200 `{"ok":true}`, `/` 200, ошибок/ворнингов в логах **0**.
- Bridge-образ `steam-calendar-bridge:check` (node:26-alpine): ✅ exit 0.
- Финальный `npm run check`: ✅ **exit 0** — tests 360/360, bridge 40/40, typegen, lint (eslint 10.16.0), tsc (6.0.3), build, auth:render (HTTP fallback — локальный chromium-1255 скачан, но не исполняется в sandbox-среде).
- Итог: `npm outdated` — **только typescript**; `npm audit` — **4 moderate** (css-what/css-select).

## 7. Playwright-верификация «ничего не изменилось на всех страницах»

- **Методика**: том прод-БД `ai_slop_app_data` скопирован в два изолированных тома (`sc_data_old`/`sc_data_new`) — прод не затрагивался; подняты `sc-old` (старый образ `steam-calendar:latest`, :5002) и `sc-new` (образ с обновлениями, :5003); в каждую копию засеян **одноразовый session-cookie** (прямой INSERT в `sessions`, steam_id владельца, TTL 2ч;-cookie `steam_calendar_session`). Обход — headless chromium 1440×900 из контейнера `mcr.microsoft.com/playwright:v1.64.1-noble` (скрипт через stdin, `require('playwright-core')` из репо через createRequire, `--network host`), страницы снимаются попарно old→new подряд (минимизация дрейфа).
- **Страницы** (все page.tsx репо): `/` (редирект на `/calendar` — одинаково у обоих), `/calendar?view=list`, `/calendar?view=grid&month=2026-12`, `/settings`, `/auth/error`.
- **Результаты**:
  - HTTP-статусы и финальные URL идентичны (все 200); **console errors — 0, pageerror — 0** на всех страницах с обеих сторон.
  - Пиксельное сравнение скриншотов (canvas, порог 8): единственное отличие — **бейдж версии в шапке** `1.2.3` (old) vs `1.2.10` (new): 1210 px = 0.093%, область x203–365 × y19–32. Это ожидаемая разница build-arg `STEAM_CALENDAR_VERSION`, не регресс.
  - На `/` первый прогон дал 1319 px (область до y130 — анимация/догрузка картинок на момент снимка); **повторный прогон с выдержкой 5с** (ожидание `.calendar-feed-with-tbd` + стабилизация) — те же 1210 px, только бейдж.
  - Текст страниц (body innerText) совпадает полностью, кроме бейджа: те же игры/даты/статусы («STRANGER THAN HEAVEN — 14 January 2027 — 35 days until release — already purchased», «By dates 17», «Until pure happiness: 81 333₸» и т.д.).
  - `net::ERR_ABORTED` на RSC-prefetch (`?_rsc=`) — есть на **обеих** сторонах (4–8/страницу), штатная отмена prefetch Next.js, не регресс.
  - Скриншоты (10 шт.) заархивированы: `/workspace/tmp/calendar-inspect/update-shots/`.
- **Вывод**: после обновлений на страницах приложения ничего не изменилось (кроме ожидаемого бейджа версии).
- **Очистка**: `sc-old`/`sc-new` удалены, тома `sc_data_old`/`sc_data_new` (с временными сессиями) удалены, образ `steam-calendar-cargocheck` удалён; прод :5000 — Up, healthy, 200.

## 8. Отчёт финализирован; коммиты

- `docs/dependency-update-report.md` переписан целиком: добавлены разделы **9** (install-scripts, cargo, node 26, финальные проверки) и **10** (Playwright-верификация), обновлены разделы 1/3/4/5/6/8 (TS7 — повторная попытка, css-what — повторная проверка, node 24→26 выполнено, cargo — обновлён и верифицирован), исправлены опечатки («итоговые ассеты и notes будут от bb12e8b» и др.).
- По явной просьбе пользователя: новая ветка **`chore/update-dependencies`** (от main), 4 логических коммита (стиль репо — imperative one-liner):
  - `5409b06` Update npm dependencies to the latest compatible versions (package.json, package-lock.json, AGENTS.md, tests/auth-render.test.mjs)
  - `39e6d50` Update the Cargo lockfile and replace yanked crates (desktop/src-tauri/Cargo.lock)
  - `eb4d702` Migrate Docker bases and CI to Node.js 26 (Dockerfile, bridge/Dockerfile, desktop/Dockerfile.base, release.yml)
  - `a376224` Add the dependency update report (docs/dependency-update-report.md)
- `docs/FRONTEND_REVIEW.md` намеренно **не включён** (untracked до начала работ, не моё изменение). `plan.md` (этот файл) — тоже untracked.

## 9. Push: блокировка workflow-scope (текущий статус)

- `git push -u origin chore/update-dependencies` → **remote rejected**: «refusing to allow an OAuth App to create or update workflow `.github/workflows/release.yml` without `workflow` scope» (токен gh — OAuth App без scope `workflow`; в ветке изменён release.yml).
- Запустил `gh auth refresh -s workflow --hostname github.com` (background, device flow): код **`0E46-8457`**, URL https://github.com/login/device. Пользователь не подтвердил → в логе **«context deadline exceeded»**, поток истёк. Push по-прежнему заблокирован.
- Варианты на будущее: (а) заново `gh auth refresh -s workflow --hostname github.com` → пользователь вводит новый код на github.com/login/device → push; (б) переделать ветку без правки `release.yml` (правка вернётся в рабочее дерево) и запушить её.

## 10. Особенности среды (выяснено по ходу — важно для будущих задач)

- **FS shell'а ≠ FS демона docker**: bind-mount'ы на `/workspace/ai_slop` и чтение `/tmp` BuildKit-демоном ненадёжны; рабочая схема — **контекст через tar из shell'а** (`tar -cf - … | docker build -f <имя-в-контексте> -`) и **скрипты через stdin** в контейнеры. При этом `-v /workspace:/workspace` в mcr/playwright-контейнеры **работает** (проверено: `ls /workspace/ai_slop/package.json` внутри).
- Локальный chromium-1255 (`~/.cache/ms-playwright`): скачан (311 МБ, ldd чист), но **не исполняется** в sandbox («cannot execute: required file not found») → auth:render идёт через HTTP-fallback; браузерная верификация — только в `mcr.microsoft.com/playwright:v1.64.1-noble` (chromium-1248, `executablePath` явно).
- LSP-ошибки «Cannot find module 'next'» / lib-типы в редакторе — **устаревший стейт** после установки/отката typescript@7; авторитетные проверки (`tsc --noEmit`, `npm run lint`, `npm run check`) зелёные.
- `npm run check` = test + test:bridge + typegen + lint + tsc --noEmit + build + auth:render; единственный CI-workflow — `release.yml` (теги `v*`), CI на push в main нет.
-prod: образ `steam-calendar:latest`, том `ai_slop_app_data` (владелец uid 1000), копия тома через `docker run --rm -v src:/from:ro -v dst:/to alpine cp -a /from/. /to/` — рабочий паттерн для old-vs-new сверок.

## 11. Итоговое состояние

- Ветка `chore/update-dependencies`: 4 коммита выше, **не запушена** (ждёт решения по workflow-scope, §9).
- Рабочее дерево: чисто, кроме untracked `docs/FRONTEND_REVIEW.md` и `plan.md`.
- Все зависимости на latest, кроме typescript 6.0.3 (7.0.2 заблокирован) и цепочки css-what/css-select (4 moderate, upstream fix нет). Node 26 внедрён везде. Приложение проверено: check exit 0, образы собраны, Playwright-сверка — изменения отсутствуют (кроме бейджа версии).
- Итоговый отчёт: `docs/dependency-update-report.md` (в коммите `a376224`).