# Отчёт об обновлении зависимостей — 2026-12-10

Статус: **все изменения в рабочем дереве, НЕ закоммичены** (по требованию). prod-контейнер на порту 5000 не тронут (старый образ `steam-calendar:latest`, отвечает 200, healthy). Итоговые решения и верификация — разделы 9–10.

## 1. Что обновлено

### Этап 1 — безопасные обновления
| Пакет | Было | Стало |
|---|---|---|
| next (exact pin) | 16.4.5 | **16.5.1** |
| eslint-config-next (exact pin) | 16.4.5 | **16.5.1** |
| tailwindcss | ^4 (4.3.4) | **^4.3.5** |
| @tailwindcss/turbopack | ^4 (4.3.4) | **^4.3.5** |
| @types/node | ^26.6.6 | **^26.6.12** |
| @types/react | ^19 (19.3.0) | **^19.3.3** |
| iron-session | ^9.0.1 | **^9.1.1** |
| @tauri-apps/cli | ^2.12.4 | **^2.13.0** |
| playwright | ^1.64.1 | **^1.65.2** |

### Этап 2 — мажорные (проверены)
| Пакет | Было | Стало |
|---|---|---|
| undici | ^7.30.1 | **^8.14.1** |
| eslint | ^9 (9.39.5) | **^10.16.0** |

### Транзитивные и ручные правки
- `cross-spawn` 7.0.6 → **7.1.2** (критическая уязвимость GHSA-ghv9-86vm-4v8m и др.; через `npm update cross-spawn`, диапазон eslint `^7.0.6` это допускает).
- `package.json` overrides: `@typescript-eslint/typescript-estree → minimatch` **11.0.4 → 11.0.12** (старый пин сам попал в уязвимый диапазон 7.4.0–11.0.7; high-уязвимости закрыты).
- `package.json`: approvals install-scripts (`ssh2@1.17.0`, `cpu-features@0.0.10`) — см. раздел 9.
- `tests/auth-render.test.mjs`: hardcoded fallback-путь chromium **1248 → 1255** (ревизия playwright 1.65.2). CI-путь (bundled `chromium.executablePath()`) не затронут.
- `AGENTS.md`: изменён **самим next 16.5.1** (добавлен блок `nextjs-agent-upgrade` reminders) — изменён фреймворком, не вручную.

### Не обновлялись (осознанно)
- `typescript` 6.0.3 → 7.0.2 — **повторно пробовано 2026-12-10, по-прежнему заблокировано**: TS 7.0.2 ставится (`--legacy-peer-deps`), сам `tsc --noEmit` его проходит, но eslint-конвейер ломается — `eslint-config-next` не загружается, в редакторе пропадают lib-типы. Причина: peer `typescript >=4.8.4 <6.1.0` и у `eslint-config-next@16.5.1` (latest), и у его canary `16.6.0-canary.11`, и у `typescript-eslint@8.75.0` (latest). Откат на 6.0.3 выполнен, check зелёный. Ждать поддержки в ECN/typescript-eslint.
- `react`/`react-dom` 19.3.1, `cheerio` 1.2.0, `ssh2` 1.17.0 — уже latest (проверено повторно 2026-12-10).
- `css-what`/`css-select` — **повторно проверено**: latest `cheerio 1.2.0` → `cheerio-select 2.1.0` → `css-select ^5.1.0` / `css-what ^6.1.0`; исправленные `css-select 7.0.0` / `css-what 8.1.0` несовместимы с диапазонами cheerio-select. См. п.4.1.

## 2. Результаты проверок

| Проверка | Результат |
|---|---|
| `npm run check` после этапа 1 | ✅ exit 0 (tests 360/360, bridge 40/40, typegen, lint, tsc, build, auth:render) |
| `npm run check` после этапа 2 (undici 8 + eslint 10) | ✅ exit 0 (те же 360/360 + 40/40; lint с eslint 10.16.0 чистый; tsc чистый — `ProxyAgent`/`Socks5ProxyAgent`/`Dispatcher` в undici 8 на месте; build OK; auth:render через HTTP fallback) |
| `npm audit` до | 12 уязвимостей (1 critical, 7 high, 4 moderate) |
| `npm audit` после | **4 moderate** (только css-what/css-select через cheerio — нет upstream fix) |
| `docker build` (node:24-alpine, временный тег `steam-calendar:update-check`) | ✅ exit 0 — npm ci и next build на новом lockfile работают в контейнере |
| Smoke-тест нового образа (порт 5001, свежая БД) | ✅ `/api/health` 200, `/` 200, логи чистые, контейнер остановлен |
| prod-контейнер (порт 5000) | ✅ 200, не перезапускался, старый образ |

Замечания:
- Локальный chromium-1255 для playwright 1.65.2 скачан, но не исполняется в этой среде (exec-бинарника) — auth:render проходит через штатный HTTP-fallback; в CI браузер скачивается автоматически. Полноценная браузерная верификация страниц выполнена в контейнере `mcr.microsoft.com/playwright:v1.64.1-noble` (раздел 10).
- `DEP0205: module.register() deprecated` в auth-render-тесте — существующее (node 26), к обновлениям отношения не имеет.

## 3. Изменённые файлы (рабочее дерево)

```
 M AGENTS.md                     (сгенерировано next 16.5.1)
 M package.json                  (версии + override minimatch 11.0.12 + approvals install-scripts)
 M package-lock.json             (переустановка дерева)
 M tests/auth-render.test.mjs    (chromium-1248 → 1255)
 M desktop/src-tauri/Cargo.lock  (полный cargo update: tauri 2.13.0, serde 1.0.230 и др.)
 M Dockerfile                    (node:24-alpine → node:26-alpine, ×3 стадии)
 M bridge/Dockerfile             (node:24-alpine → node:26-alpine)
 M desktop/Dockerfile.base       (node:24-bookworm → node:26-bookworm)
 M .github/workflows/release.yml (setup-node 24 → 26)
?? docs/dependency-update-report.md  (этот файл)
?? docs/FRONTEND_REVIEW.md      (был untracked до начала работ)
```

Откат: `git checkout -- AGENTS.md package.json package-lock.json tests/auth-render.test.mjs desktop/src-tauri/Cargo.lock Dockerfile bridge/Dockerfile desktop/Dockerfile.base .github/workflows/release.yml && npm ci`.

## 4. Оставшиеся проблемы и рекомендации

1. **css-what/css-select (4 moderate)** — цепочка `cheerio 1.2.0 → cheerio-select 2.1.0 → css-select ^5 / css-what ^6`; исправлены в css-select 7.0.0 / css-what 8.1.0, но несовместимы с диапазонами cheerio-select. `npm audit fix --force` предложил бы даунгрейд cheerio до 0.22.0 — неприемлемо. Риск невысок (парсится HTML с серверов Steam). Рекомендация: мониторить обновления cheerio; при выходе совместимой версии — обновить.
2. **TypeScript 7** — ждать, пока `eslint-config-next` (и typescript-eslint) поднимут peer до `<7`. Сейчас обновиться нельзя: lint-конвейер ломается (проверено экспериментально, раздел 1). Не обновлять.
3. **Рассинхрон версий в репо**: `desktop/src-tauri/Cargo.toml`, `tauri.conf.json`, `tauri.windows.conf.json`, `bridge/package.json` = **1.2.3** при package.json 1.2.10. CI не страдает (desktop-скрипты вызывают `scripts/release/version.mjs sync` из env/тега при сборке), но закоммиченные файлы отстают. Рекомендация: при следующем релизе прогнать `npm run version:sync` и включить в коммит bump'а версии.
4. **Node 24 → 26 — выполнено** (по решению владельца): root Dockerfile (×3 стадии) и bridge/Dockerfile → `node:26-alpine`, desktop/Dockerfile.base → `node:26-bookworm`, release.yml setup-node → 26. Финальный образ пересобран и проверен (раздел 9).
5. **Двойной release-прогон v1.2.10** (следствие переноса тега): run `48624668974` (de8bd74) собирает desktop-пакеты, run `48624836579` (bb12e8b) — все 7 джобов ✓, итоговые ассеты и notes будут от bb12e8b — корректно. Цена: ~2× CI-минуты. Правило на будущее: не двигать тег после старта release-прогона; дубль отменять через `gh run cancel`.
6. **eslint 10 / undici 8 приняты после проверки**: lint чистый, proxy-тесты зелёные. Для undici 8 ключевое изменение — h2 включён по умолчанию; юнит-тесты и smoke-тест прошли, но стоит понаблюдать за реальными запросами через прокси (lib/proxy.ts) после деплоя.

## 5. Что не сделано (по указанию пользователя)

Ничего не закоммичено, тег/релиз не трогался, prod-контейнер не пересоздавался. `node:26` внедрён в Dockerfile/CI как uncommitted-изменения (разделы 7, 9).

## 6. Аудит CI/CD-логов сборки v1.2.10

- Run 1 `48624668974` (тег на `de8bd74`) — **completed success** (10m41s), GitHub-релиз опубликован.
- Run 2 `48624836579` (тег на `bb12e8b`) — **completed success** (~18m), все 7 джобов ✓, GitHub-релиз перезалит финальными ассетами. Наборы ворнингов двух ранов **идентичны** (54 уникальных нормализованных строк, diff пустой).

### Уже решено обновлением зависимостей (исчезнут в следующем релизе)
- `npm warn deprecated eslint@9.39.5: This version is no longer supported` — в 4 джобах (checks, container ×2 стадии, linux/windows desktop). Решено: eslint ^10.16.0.
- `npm ci` → `6 vulnerabilities (4 moderate, 1 high, 1 critical)` во всех джобах. После обновления: **4 moderate** (css-what/css-select через cheerio — upstream fix отсутствует, см. п.4.1).

### Требуют решения / actionable
- `npm warn install-scripts` — **ssh2@1.17.0** (+ **cpu-features@0.0.10**): **решено** — `npm install-scripts approve ssh2 cpu-features` выполнен, см. раздел 9.
- **Yanked-крейты в `desktop/src-tauri/Cargo.lock`** (`serde 1.0.229` ×3, `pin-project-lite 0.2.18`, `sha2 0.11.2`): **решено** — полный `cargo update`, все 5 заменены, верификация в разделе 9.
- `⚠ No build cache found. Please configure build caching` (next build в checks-джоб) — информационно; опционально добавить cache в checks-джоб workflow.
- Windows-инсталлятор **без подписи** (`Signing... skipping signing the installer`) — так и задумано (нет сертифициата); у пользователей сработает SmartScreen. Опция: подпись при появлении сертификата (`bundler > windows > sign_command`).

### Безобидный шум (действия не требуют)
- Tauri: `Cross-platform compilation is experimental` — ожидаемо для cargo-xwin (сборка Windows на Linux-раннере).
- rustc `warning 5202: -OUTPUTCHARSET is disabled for non Win32 platforms` — безобидно.
- lld-link `LNK4099: Cannot use debug info for libcmt.lib` + `failed to load reference libcmt.amd64.pdb / libvcruntime.amd64.pdb` (~120 строк в windows-джоб) — в xwin-SDK нет debug-информации MSVC; релизные бинарники от этого не страдают (символы уже удалены отдельным коммитом v1.2.8).
- `Compiler family detection failed (clang-cl -E ...)` — build-скрипт крейта успешно отработал через fallback.
- `[DEP0005] Buffer() is deprecated` — внутри собственного рантайма GitHub-экшена `actions/download-artifact@v8`, не наш код.
- git `hint: Using 'master' as the name for the initial branch...` — advisory `git init` внутри actions/checkout.
- makepkg/pacman в linux desktop-джоб: `Using existing $srcdir/ tree`, `Skipping dependency checks`, `libarchive/binutils up to date -- skipping` — норма для arch-упаковки.

## 7. Проверка на актуальном Node (26) и всех зависимостях

- **Локально**: node v26.13.1 — полный `npm run check` зелёный (360/360 + bridge 40/40, typegen, lint, tsc, build, auth:render).
- **В контейнере**: образ с базой `node:26-alpine` — внутри node **v26.15.0**. Build ✅; smoke на :5001: `/api/health` 200, `/` 200, `/calendar` 200, `/settings` 307 (редирект на авторизацию — ожидаемое поведение), логи чистые.
- `npm outdated` после обновлений показывает **только typescript** (6.0.3 → 7.0.2; заблокирован peer `eslint-config-next <6.1.0`) — все остальные зависимости на latest.

## 8. Полная инвентаризация всех пакетов репозитория

- **npm root**: все dependencies/devDependencies на latest; единственное исключение — typescript 7.0.2 (peer-блок, см. п.4.2).
- **bridge**: `bridge/package.json` — **ноль зависимостей** (server.mjs только на встроенных модулях Node), lockfile нет → обновлять нечего.
- **GitHub Actions** (`release.yml`): все экшены на свежих мажорных тегах — checkout@v7 (latest v7.0.1), setup-node@v7 (v7.2.0), upload-artifact@v7 (v7.0.2), download-artifact@v8 (v8.0.2), setup-buildx@v4 (v4.4.1), login-action@v4 (v4.8.0), metadata-action@v6 (v6.2.0), build-push-action@v7 (v7.4.0).
- **Docker-базы**: на момент инвентаризации — `node:24-alpine` (root Dockerfile ×3 стадии + bridge), `node:24-bookworm` (desktop/Dockerfile.base); **после работ мигрированы на 26** (раздел 9).
- **Cargo (`desktop/src-tauri/Cargo.lock`)** — **обновлён полностью и верифицирован** (раздел 9):
  - Полный `cargo update` (в рамках диапазонов Cargo.toml: `tauri = "2"`, `serde = "1"`) затронул **159 пакетов** (lock +474/−668 строк): tauri 2.12.5→2.13.0, tauri-build/plugin/runtime-wry→2.8/2.13, **webkit2gtk 2.0.2→3.1.0**, soup3 0.5→0.9, wry 0.57→0.58, gtk-стек (atk/gdk 0.18→0.19, gdk-pixbuf/cairo-rs 0.18→0.22), serde→1.0.230, serde_json→1.0.157, sha2→0.11.3, pin-project-lite→0.2.19, плюс удаление дублей.
  - Риск снят: `cargo check` в `rust:1-bookworm` с `libwebkit2gtk-4.1-dev` — **успех** (раздел 9), т.е. webkit2gtk crate 3.x совместим с системными 4.1-библиотеками из `desktop/Dockerfile.linux`, правка системных пакетов не нужна.
- CI-верификация: в репозитории единственный workflow — `release.yml` (теги `v*` + workflow_dispatch); отдельного CI на push в main нет, поэтому верификация desktop-сборки после cargo update выполнена локально в docker (раздел 9), полный релизный билд — при следующем теге.

## 9. Финальный этап: install-scripts, cargo update, Node 26

- **install-scripts approved**: `npm install-scripts approve ssh2 cpu-features` → Approved ssh2@1.17.0, cpu-features@0.0.10. `npm ci` локально и внутри alpine-контейнера проходит; `npm install-scripts ls` → "No packages with unreviewed install scripts". В alpine без build-toolchain install.js у ssh2 штатно деградирует (pure-JS режим, exit 0), cpu-features — optional-зависимость.
- **Cargo**: полный `cargo update` применён к `desktop/src-tauri/Cargo.lock` (tauri 2.13.0, webkit2gtk 3.1.0, soup3 0.9.0, wry 0.58.2, serde 1.0.230, serde_json 1.0.157, pin-project-lite 0.2.19, sha2 0.11.3 — все 5 yanked-крейтов закрыты). **Верификация**: `cargo check` в docker `rust:1-bookworm` + `libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev libssl-dev` — **exit 0** (образ `steam-calendar-cargocheck` собран успешно, после верификации удалён). Первые две попытки упали не на зависимостях, а на отсутствовавших в верификационном контексте ресурсах tauri-build (`binaries/steam-calendar-node-x86_64-unknown-linux-gnu` и `.build/app`) — добавлены в staging-контекст, check прошёл.
- **Node 26 внедрён**: `Dockerfile` ×3 стадии → `node:26-alpine`; `bridge/Dockerfile` → `node:26-alpine`; `desktop/Dockerfile.base` → `node:26-bookworm` (образ существует); `release.yml` setup-node → `26`.
- **Финальная сборка образов**: root-образ `steam-calendar:update-check-node26` (build-arg 1.2.10) — ✅ exit 0; внутри node **v26.15.0**; smoke на :5001: `/api/health` 200 (`{"ok":true}`), `/` 200, ошибок/ворнингов в логах — **0**. Bridge-образ `steam-calendar-bridge:check` (node:26-alpine) — ✅ exit 0.
- **Финальный `npm run check`**: ✅ exit 0 — tests 360/360, bridge 40/40, typegen, lint (eslint 10.16.0), tsc (6.0.3), build, auth:render (HTTP fallback).
- **Итог**: `npm outdated` — только typescript 7.0.2 (заблокирован peer-конфликтом, см. п.4.2); `npm audit` — 4 moderate (css-what/css-select, upstream fix отсутствует, п.4.1).

## 10. Playwright-верификация: старое vs новое приложение

Методика: том прод-БД `ai_slop_app_data` скопирован в два изолированных тома (`sc_data_old`/`sc_data_new`; прод-том не изменялся). Подняты `sc-old` (старый образ `steam-calendar:latest`, :5002) и `sc-new` (образ с обновлениями, :5003), в каждую копию БД засеян одноразовый session-cookie (steam_id владельца, TTL 2ч, удаляется вместе с томом). Обход — headless chromium 1440×900 (`mcr.microsoft.com/playwright:v1.64.1-noble`), на каждой странице: скриншот, console/pageerror/requestfailed, статус и финальный URL; страницы снимаются попарно (old→new подряд) для минимизации дрейфа. Прод-контейнер :5000 не трогался (после работ — Up, healthy, 200).

Страницы: `/` (редирект на `/calendar` — одинаково на обеих сторонах), `/calendar?view=list`, `/calendar?view=grid&month=2026-12`, `/settings`, `/auth/error`.

Результаты:
- **HTTP-статусы и финальные URL идентичны** (все 200), **console errors — 0** и **pageerror — 0** на всех страницах на обеих сторонах.
- **Пиксельное сравнение скриншотов**: единственное отличие — **бейдж версии в шапке** (1210 px = 0.093% кадра, область x203–365 × y19–32): старый образ показывает `1.2.3`, новый — `1.2.10` (разница build-arg `STEAM_CALENDAR_VERSION` при сборке, ожидаемо). На `/` первый прогон дал чуть большую область (1319 px) из-за анимации/догрузки картинок на момент снимка; повторный прогон с выдержкой 5с — те же 1210 px, только бейдж.
- **Текст страниц совпадает полностью** (кроме бейджа версии): те же игры, даты и статусы («STRANGER THAN HEAVEN — 14 January 2027 — 35 days until release — already purchased», «By dates 17», «Until pure happiness: 81 333₸» и т.д.).
- `net::ERR_ABORTED` на RSC-prefetch запросах (`?_rsc=`) есть на **обеих** сторонах (4–8 на страницу) — штатная отмена prefetch в Next.js, не регресс.
- Скриншоты (10 шт., old/new × 5 страниц) заархивированы: `/workspace/tmp/calendar-inspect/update-shots/`.
- Вывод: **после обновления зависимостей на страницах приложения ничего не изменилось** — единственная видимая разница ожидаемая (бейдж версии сборки 1.2.3 → 1.2.10).

Очистка после верификации: контейнеры `sc-old`/`sc-new`, тома `sc_data_old`/`sc_data_new` (вместе с временными сессиями) и образ `steam-calendar-cargocheck` удалены.