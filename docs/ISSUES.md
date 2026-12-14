# Трекер проблем — ai_slop

Создан: 13.12.2026. База: свежий ре-ревью HEAD `dc5aa0b` (v1.2.13).
Каждая находка проверена вручную по коду (файл:line актуальны на момент создания).
Старый список проблем из предыдущей сессии оказался недостоверен — см. раздел «Отклонено при перепроверке».

## Порядок работы (обязателен для каждой проблемы, строго по шагам)

1. Пользователь выбирает проблему (по списку).
2. Я пишу подтверждающий тест и гоняю его — проблема подтверждена (до патча тест демонстрирует баг).
3. Я предлагаю варианты решения (предзаполнены в карточке проблемы).
4. Пользователь выбирает решение.
5. Я делаю патч.
6. Я пишу тест на патч: подтверждает, что проблема закрыта и нет аффектов; прогоняю полный `npm run check`.
7. Коммичу.
8. Закрываю задачу в этом файле (статус ✅).
9. Иду к следующей задаче по списку.

## Замечание по тестам

Тесты репо: `node --test --experimental-strip-types tests/*.test.ts` — чистые TS-тесты
плюс source-string assertions (см. `tests/game-card-split.test.ts`). jsdom / рендеринг React
в тестовой инфраструктуре НЕТ. Для UI-проблем: либо вынести логику в чистую функцию
(предпочтительно), либо source-string assertion; DOM-тесты потребуют новой инфраструктуры (jsdom) —
решать отдельно.

## Легенда статусов

- ⬜ не начата
- 🔧 в работе
- ✅ исправлено (закоммичено)
- ❌ отклонено (не подтвердилась при проверке)

---

## HIGH

### H-01 ✅ — Дроп во время in-flight save удаляет manual-карточку

> Закрыто 13.12.2026, коммит `31ae1db`. Решение: B — `saving` убран из guard в `onDrop`
> (`if (!game) return;`), POST разрешён во время save; состояние `saving` — только для
> CSS-класса. Тест: `tests/drop-during-saving.test.ts` (красный до патча, зелёный после;
> полный `npm run check` exit 0).

- `components/DayDropZone.tsx:67-69` — `onDrop` выходит рано: `if (!game || saving) return;`
  ДО `markDropHandled(game.appid)` (строка 69). При этом `onDragOver` (строки 54-59)
  НЕ проверяет `saving` — ячейка подсвечивается и приглашает дроп.
- `components/GameCard.tsx:132-142` — `onDragEnd`: если `consumeDropHandled(appid)` false
  и `removesOnDragOut` и `game.dateSource === "manual"` → `void clearReleaseDate()`.

Сценарий: пользователь тащит manual-карточку Y на ячейку X; предыдущий дроп на X ещё
сохраняется (`saving === true`); ячейка подсвечивается, дроп «глотается» без регистрации;
по dragend срабатывает удаление → **карточка Y удалена с календаря вместо переноса**.
Молчаливая потеря данных, триггерится одним пользователем.

Тест: source-string assertion (порядок: `markDropHandled` до early-return по `saving`)
или extraction решения дропа в чистую функцию (`saving/game/dateSource` → действие).

Решения:
- A) Вызвать `markDropHandled(game.appid)` до early-return по `saving` (интент зарегистрирован,
  удаление на dragend не срабатывает; сам POST можно пропустить).
- B) Разрешить POST во время `saving` (убрать `saving` из guard; серверный upsert атомарен —
  `bridge`-style `INSERT ... ON CONFLICT`), плюс A.
- C) В `GameCard.onDragEnd` удалять только при явном «drag out of calendar» (см. M-01).

### H-02 ✅ — Ошибка SFTP-записи проглатывается: деплой «успешен» со старым ingest-ключом

> Закрыто 13.12.2026, коммит `6a21e47`. Решение: A — ветка `writeError` теперь делает
> `reject(writeError)` (chmod при ошибке убран); верхнеуровневый `catch` в `deployBridge`
> уже превращает throw в `{ ok:false, code:"remote", detail: sanitizeRemoteDetail(...) }` —
> отдельный код `"write"` не потребовался. Тест: `tests/bridge-deploy-write-error.test.ts`
> (source-assertion на ветку `writeError` + поведенческий тест: fake-сессия с падающим
> `writeFile` → деплой возвращает `ok:false, code:"remote"`; красный до патча, зелёный после;
> полный `npm run check` exit 0). Stream-per-`conn.sftp(...)` — отдельная заметка, не в scope.

- `lib/bridge-deploy.ts:303-317` — `writeFile`: при `writeError` выполняется `chmod`
  (файл может не существовать / быть недописан) и promise **резолвится** — ошибки нет.
- `lib/bridge-deploy.ts:448-454` — через этот `writeFile` пишутся `compose.yml` + `Caddyfile`;
  затем `pull`/`up -d`/health-check уже работающего контейнера (:456-482) и возврат
  `ok: true` со свежим `ingestKey` (:397).

Сценарий: на удалённом диске кончилось место / права → compose не обновился → старый
контейнер жив со СТАРЫМ ingest key → деплой рапортует успех, но каждый последующий
`pushCalendarSnapshot` (`lib/calendar-bridge.ts:161-180`) получает 401; фид мёртв,
UI говорит «задеплоено». Бонус: каждый `conn.sftp(...)` (:304) открывает новый stream,
который не закрывается до `conn.end()` (:493).

Тест: `createSsh2Session` не экспортируется, `BridgeDeployDeps.connect` инъекция (:363-370)
обходит её — pragmatically: source-string assertion в `tests/bridge-deploy.test.ts`
(файл уже делает source-checks) или export-for-test seam + стаб ssh2.

Решения:
- A) `writeFile` реджектит на `writeError`; `deployBridge` возвращает `ok:false, code:"write"`.
- B) Ретрай один раз, затем реджект.
- C) После записи делать read-back/stat-верификацию перед продолжением.

---

## MEDIUM

### M-01 ✅ — Отмена перетаскивания (Esc) удаляет manual-карточку

> Закрыто 13.12.2026, коммит `3192437`. Решение: D1 — в `components/drag-drop-state.ts`
> добавлены `markDragCancelled(appid)`/`consumeDragCancelled(appid)` (сброс в
> `resetDropHandled()`); `GameCard` получает `onDragCancel` → маркер, и `onDragEnd`
> перед удалением проверяет `consumeDragCancelled`. Esc — no-op; фича «вытащил за
> календарь — удалилось» для мыши сохранена. Тест: `tests/drag-cancel-clears.test.ts`
> (красный до патча, зелёный после; второй тест фиксирует отсутствие аффектов;
> полный `npm run check` exit 0). Варианты A/B/C из карточки не нужны — чинили баг, а не фичу.

- Тот же путь `components/GameCard.tsx:132-142`: при Esc посреди дрога drop не происходит,
  `markDropHandled` не вызывается, `consumeDropHandled` false → `clearReleaseDate()`
  для карточек `dateSource === "manual"`. Отменённый жест должен быть no-op.

Тест: DOM-поведение (drag events) требует jsdom; минимум — source-string assertion
или extraction логики «удалять ли на dragend» в чистую функцию.

Решения:
- A) Убрать удаление на dragend вовсе (удалять только явным действием: модалка/кнопка).
- B) Оставлять, но требовать подтверждение перед удалением.
- C) Удаление только при броске в выделенную «корзину»-зону.

### M-02 ❌ — ICS/bridge-фид группирует по неза-shift-анным датам, web-UI — по сдвинутым

> Отклонено 13.12.2026 после эмпирической проверки (одноразовый скрипт
> `node --experimental-strip-types` над `buildIcsCalendar` + `shiftReleaseDatesToLocal`
> для UTC+13; скрипт удалён). Все три тезиса карточки не подтвердились:
> 1. `shiftReleaseDatesToLocal` сдвигает только игры с числовым `releaseTs` — date-only
>    игры не шифтятся и в web (web-ячейка 2026-12-31 = ICS all-day DTSTART 20261231).
> 2. Сдвинутая игра (есть `releaseTs`) получает в ICS абсолютный `DTSTART` (timed),
>    который в TZ клиента отображается той же локальной датой, что и web-ячейка
>    (PT 31.12 17:00Z, UTC+13: web 2027-01-01; DTSTART 20261231T170000Z → у клиента
>    2027-01-01 06:00). Расхождения дат между поверхностями нет.
> 3. UID строится из сырой PT-даты (`group.iso`) и от TZ не зависит (UID идентичен при
>    tz-null и UTC+13) — тезис «при смене TZ меняются UID → дубли» ложен. Вариант A
>    карточки сделал бы UID TZ-зависимым и принёс бы ровно эти дубли.

- `components/CalendarFeed.tsx:81-82` — единственное место со сдвигом:
  `loadCalendarFeedData(session, tz)` затем `shiftReleaseDatesToLocal(result.games, tz)`.
- `app/calendar/ics/route.ts:58-59` и `lib/calendar-bridge.ts:145-146` —
  `loadCalendarFeedDataUncached(session, tz)` → сразу `buildIcsCalendar`, без сдвига.
- `lib/ical.ts:125` — группировка по сырому `releaseDate`; :162 — дата группы вшита в UID
  (`UID:steam-calendar-${appid}-${group.iso}@steamcalendar`).

Сценарий: date-only игра `2026-12-31` (PT-якорь) у пользователя UTC+13 в web-календаре
попадает на `2027-01-01`, а в подписанном ICS all-day событии остаётся `2026-12-31` —
одна игра в двух разных днях в зависимости от поверхности. При смене таймзоны меняется
UID → календарные клиенты могут дублировать события вместо обновления.

Тест: чистая функция — `buildIcsCalendar` с PT-anchored `releaseDate` vs
`shiftReleaseDatesToLocal`-копией; ассерт расхождения DTSTART/UID.

Решения:
- A) Применять `shiftReleaseDatesToLocal` и в ICS/bridge-фидах перед `buildIcsCalendar`.
- B) Убрать сдвиг из web-UI (везде PT-даты) — ломает текущий UX.
- C) Оставить и задокументировать (не recomended: рассинхрон для пользователя реален).

### M-03 ✅ — Open redirect через Referer в 4 route handlers

> Закрыто 13.12.2026, коммит `2b7f31d`. Решение: B — чистая функция
> `safeBackUrl(referer, expectedOrigin, excludePathname?)` вынесена в
> `lib/safe-back-url.ts`; theme-роут переведён на неё (поведение сохранено,
> `/theme` — exclusion). 4 auth-роута: валидный same-origin referer (path+search,
> hash срезан), ветка `/settings` навешивает бейдж `?saved=X`, fallback —
> `${getExternalOrigin(req)}/`. Три старых теста, пинившие уязвимый формат
> (литерал `/settings?saved=X`), обновлены на новый. Тест:
> `tests/auth-referer-origin.test.ts` (красный до патча, зелёный после:
> source-assertions по 4 роутам + side-effect + юнит-тесты чистой функции;
> полный `npm run check` — 428/428 + bridge 40/40, exit 0).

- `app/auth/lang/route.ts:30`, `app/auth/tz-offset/route.ts:30`,
  `app/auth/calendar-bg/route.ts:35`, `app/auth/calendar-card-scale/route.ts:30` —
  одинаковый код: `return NextResponse.redirect(referer);` без валидации origin.
  Ветки `/settings` редиректят на `${target.origin}/settings?...` также без проверки.
- Эталон безопасности в этом же репо: `app/theme/route.ts:19-33` (`safeBackUrl` —
  проверяет `target.origin !== expected.origin` → reject). `docs/CODE_OVERVIEW.md:369`
  документирует theme-route как «Redirects back to the referer origin **when safe**».

Сценарий: POST-форма на `/auth/lang` с подставным Referer → 303 на URL атакующего.
Браузер сам ставит Referer, поэтому прямая векторизация ограничена (нужен контроллируемый
авторендеринг формы), но код сам считает это небезопасным (см. theme-route).

Тест: `safeBackUrl`-подобная валидация — чистая функция (referer + origin), юнит-тестится;
либо source-string assertion на наличие origin-check в 4 роутах.

Решения:
- A) Продублировать `safeBackUrl`-проверку в 4 роутах.
- B) Вынести `safeBackUrl` в общий lib и использовать в theme + 4 роутах (рекомендуется).

### M-04 ✅ — Доверенный Host/X-Forwarded-Host формирует OAuth return_to и редиректы

- `lib/requestOrigin.ts:3-14` — если `AUTH_BASE_URL` не задан, origin берётся из
  `x-forwarded-host`/`host` заголовков без allowlist.
- Потребители: `app/auth/login/route.ts:8-9` (Steam `return_to`), `lib/auth.ts:8`
  (`returnTo = ${normalizedOrigin}/auth/callback`), редиректы в `app/auth/callback/route.ts`,
  `app/auth/logout/route.ts:10`, `app/theme/route.ts:45`.

Сценарий: при выставленном сервере (или прокси, пробрасывающем клиентский Host) запрос с
подставным Host → login-редирект уводит Steam `return_to` на host атакующего; callback/logout
редиректы оседают на чужом origin. Митигируется установкой `AUTH_BASE_URL`.

Тест: `getExternalOriginFromHeaders(headers)` — уже чистая функция от `Headers`;
тест с подставным `host` документирует поведение (до патча — дыра, после — reject/allowlist).

Решения:
- A) Требовать `AUTH_BASE_URL` в production (fail fast при старте).
- B) Allowlist origins через env.
- C) Задокументировать требование `AUTH_BASE_URL` для production-деплоя.

✅ Закрыто (коммит `ee1dfb5`, вариант A + доки по решению владельца):
- `lib/requestOrigin.ts` — в production без `AUTH_BASE_URL` `getExternalOriginFromHeaders`
  бросает ошибку вместо доверия `Host`/`X-Forwarded-Host` (fail fast; тянет за собой
  `getExternalOrigin` и `shouldUseSecureSessionCookie`). Dev-поведение и приоритет
  `AUTH_BASE_URL` не изменены. Tauri-сборка не затронута: sidecar всегда передаёт
  `AUTH_BASE_URL=http://127.0.0.1:{выбранный порт}` (`desktop/src-tauri/src/sidecar.rs:149`,
  порт плавающий — 3721+scan, но env вычисляется из фактического порта).
- `.env.example` — `AUTH_BASE_URL` помечен обязательным в production; зафиксировано,
  что это **внешний** origin (браузерный host/порт), а не внутренний порт контейнера (3000).
- `docker-compose.yml` — дефолт `AUTH_BASE_URL` выводится из host port:
  `${AUTH_BASE_URL:-http://localhost:${PORT:-5000}}` (проверено `docker compose config`:
  дефолт → 5000, `PORT=8080` → 8080); README (`AUTH_BASE_URL`, `PORT`) синхронизирован.
- Предупреждение о несовпадении портов в stdout контейнера (по решению владельца):
  `docker-compose.yml`/`scripts/docker-run.sh` передают опубликованный порт как
  `PUBLIC_PORT`; `docker/entrypoint.mjs` пишет WARNING в stdout, если у `AUTH_BASE_URL`
  задан явный порт ≠ `PUBLIC_PORT` (типичная причина логин-лупа). Без явного порта
  (reverse proxy, `https://domain`) — молчит, startup не блокирует.
- Тесты: `tests/request-origin-host.test.ts` (2/2: production-throw + side effect),
  `tests/docker-port-warning.test.ts` (3/3: поведенческий spawn entrypoint + source
  assertions на лаунчеры). Полный check: 433/433 + 40/40, exit 0.

### M-05 ✅ — Login CSRF: в Steam OpenID нет state/nonce

- `lib/auth.ts:9-16` — параметры login-запроса не содержат `state`/nonce.
- `app/auth/callback/route.ts:34-51,84-91` — верификация только подписью; при успехе
  сессия сохраняется безусловно (`saveSteamSession`).

Сценарий: атакующий начинает login от своего аккаунта (получает валидно подписанный
assertion на `return_to = <site>/auth/callback`), затем заманивает жертву по этому callback URL.
`check_authentication` проходит (подпись genuine), браузер жертвы получает сессию
аккаунта атакующего; всё, что жертва сохранит (API key, store region), ляжет на профиль
атакующего.

Тест: частично — `buildSteamOpenIdLoginUrl`/`collectSignedOpenIdParams` чистые и
assertable (наличие/отсутствие nonce); полный поведенческий тест — через мок `verifySteamOpenId`
(паттерн `tests/auth-flow.test.ts`).

Решения:
- A) Нонс в `return_to` (Steam подписывает return_to и эхоет его в assertion) + cookie;
  в callback сверить нонс из verified return_to с cookie. OpenID 2.0 не имеет встроенного
  `state`, поэтому нонс именно в return_to.
- B) Задокументировать риск как принятый.

✅ Закрыто (коммит `2ee0fb8`, вариант A):
- `lib/auth.ts` — `buildSteamOpenIdLoginUrl(origin, loginState)` (state-аргумент
  обязательный, fail-closed): `return_to=<origin>/auth/callback?state=<nonce>`;
  экспортированы `LOGIN_STATE_COOKIE = "steam_login_state"` и чистая
  `extractLoginState(returnTo)`.
- `app/auth/login/route.ts` — `randomBytes(16).hex` нонс, cookie HttpOnly/SameSite=Lax/
  maxAge 600s/Path=/, `secure` через `shouldUseSecureSessionCookie`.
- `app/auth/callback/route.ts` — после `verified.ok`: сверка нонса из verified
  `openid.return_to` с cookie; при отсутствии/расхождении → `/auth/error?reason=bad_state`
  (лог `auth.callback.bad_state`); при успехе cookie гасится (`cookies.delete`,
  одноразовость). Нонс покрыт подписью Steam (`return_to` входит в `openid.signed`) —
  подстановка/правка невозможны; replay чужого signed callback отбит (у жертвы нет
  нонса атакующего в cookie).
- `app/auth/error/page.tsx` + `i18n/{en,ru}.json` — лейбл `auth.reason.bad_state`.
- Тесты: `tests/login-csrf.test.ts` (5/5: nonce в return_to, `extractLoginState`,
  source-assertions login/callback, side-effect — return_to остаётся подписуемым);
  обновлён устаревший ассерт `tests/auth-flow.test.ts:106` (return_to теперь со state);
  `tests/auth-render.test.mjs` адаптирован под реальное поведение браузера:
  `captureLoginState` (реальный `/auth/login` → Set-Cookie + нонс из Location),
  `buildCallbackUrl` со state в return_to, cookie `steam_login_state` в обоих флоу,
  `waitForVerification` с state-версией return_to. Полный check: 438/438 + 40/40, exit 0.

### M-06 ✅ — /api/steam/webhook без аутентификации, задокументирован nullptr, вызывающих нет

- `app/api/steam/webhook/route.ts:71-125` — нет проверки сессии/секрета/rate limit
  (grep по `requireSteamSession|getSteamSession|token|secret|rateLimit` — пусто);
  поля тела уходят в upstream fan-out: до 100 appid на вызов (`MAX_APP_IDS = 100`, :16),
  caller-supplied `steamId` достигает `scheduleAppDetailsRetry` (`lib/steam.ts:527-535`).
- Документация: README упоминает webhook один раз (строка 446, только про `requestId`);
  в `docs/CODE_OVERVIEW.md` секции нет; вызывающих в `lib/`, `bridge/`, `components/` нет.

Сценарий: любой клиент в интернет repeated POST → сервер делает Steam API-вызовы от его
имени (quota exhaustion / DoS-амплификация), кэш-загрязнение под выбранным атакующим `storeCc`.

Тест: parse-хелперы (`parseAppIds`, `parseSteamId`) не экспортированы — extraction в lib
для юнит-теста; иначе source-string assertion («в роуте нет session/token check»).

Решения:
- A) Удалить endpoint (вызывающих в репо нет).
- B) Добавить shared-secret auth + задокументировать ожидаемого отправителя.
- C) Оставить, задокументировать + rate limit.

✅ Закрыто (коммит `9818018`, вариант A — удаление):
- Подтверждение дыры поведенческое: анонимный POST с валидным телом возвращал
  **200** и реально уходил в `getAppDetails` (тест удалён вместе с роутом).
- Верификация «не используется» по решению владельца: grep по всем исходникам
  (`app/`, `lib/`, `components/`, `bridge/`, `scripts/`, `desktop/` src, `proxy.ts`,
  `.github/`, docker/Caddyfile) — ноль потребителей; единственные совпадения —
  артефакты сборки (`desktop/src-tauri/target/`, `tsconfig.tsbuildinfo`) и старые
  логи `.tmp-validation/`. Bridge (удалённый комп) — stateless `.ics` relay: только
  приём `POST /ingest` от приложения и выдача `GET /f/<token>` для Google; исходящих
  вызовов в приложение не имеет вообще. Git-история: роут добавлен в catch-all
  коммите `c8bbfce`, отправитель/назначение не задокументированы.
- Удалён `app/api/steam/webhook/route.ts`; README-секция «Request ID» (документировала
  поведение удалённого endpoint) убрана. `lib/request-context.ts` оставлен: нужен
  `lib/debug.ts` (`getCurrentRequestId`), покрыт `tests/request-context.test.ts`,
  потребителей у `runWithRequestId` больше нет (dormant, не dead code).
- `tests/steam-webhook-auth.test.ts` переписан в regression-guard: роут не должен
  вернуться без аутентификации (assert отсутствия файла). Полный check: 439/439 +
  40/40, exit 0.

### M-07 ✅ — Тема «system» не реагирует на смену темы ОС при открытой странице

- `app/layout.tsx:17` — `themeScript` одноразовый: читает cookie, вешает классы один раз;
  единственный `matchMedia` в приложении — внутри этого скрипта (grep подтверждает).
- `app/globals.css:3` — dark класс-базисный: `@custom-variant dark (&:where(.dark, .dark *));`
  — все `dark:`-утилиты Tailwind зависят от `.dark`.
- `app/globals.css:94` — `@media (prefers-color-scheme: dark)` для `html:not(.light)`
  обновляет CSS-переменные Лайв.

Сценарий: пользователь на «system» переключает ОС в dark → CSS-переменные переворачиваются,
но `dark:`-классы не обновляются → смешанная/нечитаемая UI до ручного reload.

Тест: DOM-only (нужен jsdom/браузер) или extraction логики listener в subscribable-модуль.

Решения:
- A) Небольшой client-компонент/расширение скрипта: `matchMedia`-listener, переключающий
  `.dark` при `theme-system` (рекомендуется, минимально).
- B) Убрать опцию «system» (только light/dark).
- C) Перевести всё на CSS-переменные без `dark:`-классов (большой рефакторинг).

✅ Закрыто (коммит `0b7db46`, вариант A):
- Новый чистый модуль `lib/system-theme.ts`: `applySystemThemeClasses(target, preference,
  prefersDark)` — no-op для явных тем (dark/light/lightExperimental), для system
  гарантирует `.theme-system` и переключает `.dark` по prefersDark; `watchSystemTheme(query, onChange)`
  — подписка на matchMedia change с fallback на legacy `addListener`/`removeListener` и
  возвращаемым unsubscribe.
- Новый клиентский компонент `components/SystemThemeSync.tsx` (рендерит null): при
  `theme === "system"` монтирует listener и синхронизирует `.dark` на `document.documentElement`
  живьём; initial-состояние тоже прогоняется через `applySystemThemeClasses` (страховка от
  гонки cookie/рендер). Подключён в `app/layout.tsx` рядом с `TimezoneSync`.
- Тест `tests/system-theme.test.ts` (6/6): fake-element classList + fake matchMedia
  (modern/legacy API), no-op для явных тем, source-assert что layout рендерит SystemThemeSync.
  DOM не нужен — логика вынесена в subscribable-модуль (второй вариант из «Тест:» карточки).
- Полный check: 445/445 + 40/40, exit 0. Ручной сценарий: открыть страницу на «system»,
  сменить тему ОС → `.dark` переключается без reload, CSS-переменные и `dark:`-утилиты
  согласованы.

### M-08 ❌ — Очистка bridge-деплой-черновика недостижима после успешного деплоя

> Отклонено 13.12.2026 решением владельца (wont-fix). Баг реален и подтверждён
> поведенчески-статически (cleanup — ребёнок триггера, children рендерятся только при
> `open`; на пути `bridgeNoticesInPopover=true` после `?bridge=deployed` не монтируется),
> но владелец счёл impact достаточно низким (устаревшая предзаполненная форма деплоя,
> лечится ручной очисткой полей) и решать не будет. Подтверждающий тест
> `tests/bridge-deploy-cleanup.test.ts` удалён, чтобы не красить suite.

- `components/CalendarSubscriptionMenu.tsx:215` — `<BridgeDeployDraftCleanup />` рендерится
  как ребёнок `CalendarSubscriptionModalTrigger`.
- `components/CalendarSubscriptionModalTrigger.tsx:35` — `useState(initialOpen)`;
  :85-89 — children рендерятся только внутри `{open ? <CalendarSubscriptionPopover>{children}…`.
- `components/BridgeDeployDraftCleanup.tsx:8-16` — при маунте читает `?bridge=<status>`,
  при success-статусе вызывает `clearBridgeDeployDraft()`.

Сценарий: успешный деплой → возврат с `?bridge=deployed`, но если `bridgeNoticesInPopover`
истина (или пользователь не открывает поповер) → `initialOpen === false` → cleanup не
монтируется → черновик не очищен; при следующем открытии формы деплой предзаполнен
устаревшими domain/host/user/port.

Тест: чистая часть (решения жизненного цикла черновика) извлекаема и тестирована repo-style;
mount-conditional rendering требует DOM.

Решения:
- A) Поднять `<BridgeDeployDraftCleanup />` Above поповера (рендерить безусловно) — тривиально.
- B) Выполнять очистку эффектом в самом `CalendarSubscriptionMenu`.

---

## LOW

### L-01 ✅ — DELETE /api/release-date рапортит неудачу через HTTP 200

- `app/api/release-date/route.ts:45-51` — `return NextResponse.json({ ok });` без маппинга
  статуса; `removeManualReleaseDate` возвращает `false` для невалидного appid
  (`lib/manual-release-dates.ts:96`). POST в этом же файле делает правильно (:42 —
  `status: ok ? 200 : 400`).
- Сценарий: клиент шлёт DELETE с отсутствующим/битым appid (→ NaN), получает 200 и
  «shows deleted», хотя ничего не удалено.
- Тест: source-string assertion или extraction маппинга статуса.
- Решения: A) Как POST: `status: ok ? 200 : 400`. (Явно, вариантов мало.)

✅ Закрыто (коммит `5205e25`, вариант A):
- Патч: `return NextResponse.json({ ok }, { status: ok ? 200 : 400 });` — контракт
  согласован с POST того же роута (:42).
- Тест поведенческий (не source-assertion): `tests/release-date-delete-status.test.ts`
  импортирует сам роут и зовёт `DELETE(new Request(...))` — missing appid и
  appid="not-a-number" → ожидался 400, был 200 (красный до патча). Инфраструктура:
  в `tests/ts-extension-resolver.mjs` вернулся `@/`-маппинг + stub `@/lib/session`
  (`tests/session-stub.mjs`, signed-in steamId); реальный `next/server` через
  существующий маппинг; `DB_SQLITE_PATH` в temp-каталог (hermeticity; invalid-appid
  путь БД не трогает).
- Побочный эффект патча для UI: `GameCard.tsx:94` (`if (response.ok) router.refresh()`)
  теперь при неудалении НЕ делает бессмысленный refresh — кнопка остаётся, ложного
  «успеха» нет.
- Полный check: 447/447 + 40/40, exit 0.

### L-02 ✅ — /api/wishlist-total возвращает 200 для signed-out, соседние эндпоинты — 401

- `app/api/wishlist-total/route.ts:14-21` — возвращает результат без маппинга статуса;
  для no-session это `{ ready: false, reason: "signed_out" }` (`lib/wishlist-total-cache.ts:157-159`)
  с HTTP 200. Контраст: `app/api/history/route.ts:11` — `status: reason === "signed_out" ? 401 : 200`;
  `app/api/account-stats/route.ts:11` — `status: stats.ready ? 200 : 401`.
- Сценарий: dashboard-клиент трактует 401 как «сессия истекла», но для той же истёкшей
  сессии от `/api/wishlist-total` тихо рендерит пустой wishlist.
- Тест: source-string assertion или extraction маппинга.
- Решения: A) Маппить signed_out → 401 как у соседей. B) Оставить 200, задокументировать контракт.

✅ Закрыто (коммит `7beb0a6`, вариант A):
- Патч: helper `statusForWishlistBody(body)` (`reason === "signed_out" ? 401 : 200`,
  образец `history/route.ts:11`) применён ко всем трём return-веткам GET
  (refresh=1 / cached / refreshed). Тело ответа не изменено — состояние по-прежнему
  в `body.reason`.
- Тест поведенческий: `tests/wishlist-total-signed-out.test.ts` — зовёт сам роут с
  signed-out stub-сессией, ожидал 401, был 200 (красный до патча). Инфраструктура:
  `tests/session-stub.mjs` → `tests/session-stub.ts` (типизирован, добавлен
  `__setSession`), resolver маппит `@/lib/session` на него; signed-in default
  сохранён (L-01 тест не задет).
- Анализ влияния на UI (единственный fetcher — `WishlistPriceCounter.tsx:62`):
  при `!signedIn` компонент не грузит и не рендерится (:49, :138) — 401 достижим
  только в edge-кейсе «сессия протухла при открытой странице». Там: ready-тотал
  сохраняется как и раньше (merge не вызывается, `setPending(false)` в else-ветке :77);
  никогда не готовый тотал теперь даёт честный «unavailable» (isTerminalFailure по
  `!total && !pending && !refreshing`) вместо вечного «…» (placeholder). Регрессии нет.
- Полный check: 448/448 + 40/40, exit 0.

### L-03 ✅ — Forced refresh стирает кэш wishlist до refetch; при ошибке не остаётся ничего

- `app/api/wishlist-total/route.ts:16-20` — при `refresh=1` вызывает
  `getWishlistTotalForSession(session, { refresh: true, force: true })`.
- `lib/wishlist-total-cache.ts:162-164` — `force` сначала вызывает `clearWishlistTotalCaches(steamId)`;
  если затем `collectUpcoming` бросает — возвращается `{ ready: false, reason: "not_cached" }`
  (:194-205), старый кэш уже удалён.
- Сценарий: пользователь жмёт «refresh total» во время сбоя у Steam → кэш стёрт, UI показывает
  «not cached» до следующего успешного rebuild.
- Тест: моки `collectUpcoming`/cache-store; паттерн temp-dir + env из `tests/auth-flow.test.ts`.
- Решения: A) Стирать кэш только после успешного fetch (или rebuild-then-swap).

✅ Закрыто (коммит `51215c6`, вариант A — rebuild-then-swap):
- Патч: пре-клир `clearWishlistTotalCaches` удалён вместе с функцией и мёртвыми
  хелперами (`addCachedAppid`/`addUpcomingAppids`/`addWishlistAppids`) и ставшими
  неиспользуемыми импортами префиксов. Force-ветка в `getWishlistTotalForSession`:
  `collectUpcoming(session, { force: true })`; при ошибке — остаются старые кэши
  (aggregate/wishlist читаются до rebuild), `not_cached` только если нечего сохранить.
- `shouldRefreshCaches` теперь `refresh && !wishlistCheckedForRefresh && (!wishlist || force)`:
  force всегда ретраит `fetchWishlist({ refresh: true })` (семантика swap: запись только
  при успехе); при ошибке ретрая держит старый wishlist, `wishlist_failed` — только если
  кэша нет вообще.
- Проброс force: `collectUpcoming(session, { force? })` (`lib/upcoming.ts`) →
  `loadUpcomingWithCache` (`lib/aggregate-cache.ts`): `force` пропускает fresh
  early-return и ждёт rebuild (успех → `cacheSet` перетирает; отказ → reject, кэш не
  тронут) вместо фонового refresh со сдачей stale.
- Тесты: `tests/wishlist-force-refresh.test.ts` (красный до патча: упавший force стирал
  кэши и отдавал `not_cached`; теперь — обе записи живы, ответ `ready: true` со старыми
  тоталами, реfetch реально предпринят) и `tests/aggregate-cache-force.test.ts` (юнит:
  force обходит fresh и перетирает значение; упавший force не трогает кэш).
- Инфраструктура: `tests/upcoming-stub.ts`, `tests/wishlist-stub.ts`,
  `tests/stubbed-steam-resolver.mjs` — стабы подключаются только тем тестом, который
  явно зарегистрировал этот резолвер (общий `ts-extension-resolver.mjs` не тронут:
  иначе стабы протекали бы в `wishlist-total-cache.test.ts`, где нужны реальные
  модули + мок `fetch`). Грабли: env-переменная не видна loader-thread резолвера —
  поэтому отдельный файл резолвера, а не флаг.
- Существующий тест `tests/wishlist-total-cache.test.ts:144` обновлён: Side-эффект
  пре-клира (удаление app-details-кэшей удалённых из wishlist игр) по варианту A
  снят осознанно — инвертирована ассерция на «запись живёт до TTL»; основная
  семантика теста (удаление stale-кандидатов из результата) не изменена и зелёная.
- Полный check: 451/451 + 40/40, exit 0.

### L-04 ✅ — reconcile перезаписывает manual-дату UTC-днём и стирает releaseTime

- `lib/manual-release-dates-core.ts:61-64` — `realReleaseDateFor`:
  `date.toISOString().slice(0, 10)` — UTC-день, тогда как система якорит даты на Pacific
  (`lib/release-time-core.ts:15 STORE_UTC_ZONE = "America/Los_Angeles"`), а ячейки юзера — локальные.
- `lib/manual-release-dates.ts:130-141` — reconcile вызывает `setManualReleaseDate` с
  `releaseDate: real`, `releaseTime: null` (стирание времени — осознанное, см. комментарий;
  баг именно в UTC-дне).
- Сценарий: игра с релизом `2026-06-30 20:00 PT` (= `2027-07-01 03:00 UTC`) получает
  manual-запись, перезаписанную на `2027-07-01` — на день позже и PT-даты релиза, и
  post-shift web-отображения.
- Тест: чистая функция — `realReleaseDateFor` с фиксированным `nowTs`.
- Решения: A) Считать день реального релиза в tz релиза/пользователя (PT-якорь), не UTC.

✅ Закрыто (коммит `801b741`, вариант A):
- Патч: `realReleaseDateFor` (`lib/manual-release-dates-core.ts:63-64`) — вместо
  `date.toISOString().slice(0, 10)` (UTC-день) теперь
  `localDateFromTs(ts, { kind: "iana", zone: STORE_UTC_ZONE })`: день считается в
  Pacific (America/Los_Angeles), тот же якорь, что у всего приложения. Стирание
  `releaseTime` в reconcile (`lib/manual-release-dates.ts:138`) не тронуто — оно
  осознанное («the real release owns the date now»).
- Красный тест: `tests/manual-release-date-reconcile.test.ts` —
  `fullReleaseTs = 1782874800` (2026-06-30 20:00 PDT = 2026-07-01T03:00Z): было
  `'2026-07-01'` (UTC-день, на день вперёд), стал `'2026-06-30'`. Второй кейс
  (утренний релиз 09:00 PT, UTC/PT-дни совпадают) — защита от перекоррекции,
  зелёный и до патча.
- Проверка соседей: ts-ы в `tests/early-access.test.ts:149-165` (1788937200 =
  07:00 UTC = 00:00 PDT; 1600353507 = 15:58 UTC = 08:58 PDT) дают совпадающие
  UTC/PT дни — патч не ломает; прогон подтвердил.
- Полный check: 453/453 + 40/40, exit 0.

### L-05 ✅ — Инвалидация EA-кэша — постоянный no-op

- `lib/auth-store.ts:460` — `deleteCacheByExactOrPrefix(`${EARLY_ACCESS_OWNED_CACHE_PREFIX}${steamId}`)`.
- Реальный ключ (`lib/early-access.ts:28-29`):
  `${EARLY_ACCESS_OWNED_CACHE_PREFIX}getitems2:${steamId}:${keyHash(apiKey)}:${storeCc}`.
- Семантика удаления (`lib/cache-store.ts:80-90`): `key = prefix` OR `key LIKE prefix:%`.
  `earlyaccess:owned:details:v4:<steamId>[:%]` никогда не матчится на `…v4:getitems2:<steamId>:…`
  (между префиксом и steamId стоит `getitems2:`).
- Влияние сейчас сдержано: реальный ключ встраивает `keyHash(apiKey)`/`storeCc`, поэтому
  записи под старыми настройками недостижимы после смены настроек — просто висят до TTL.
  Интент тихо сломан; соседние инвалидации (`auth-store.ts:456-459`) матчатся корректно.
- Тест: засеевать кэш-строку реальным форматом ключа, прогнать паттерн инвалидации,
  ассертить количество удалений.
- Решения: A) Починить префикс под реальный формат ключа (удалять по
  `${PREFIX}getitems2:${steamId}`). B) Удалить вызов (записи и так истекают по TTL) —
  но интент инвалидации теряется.

✅ Закрыто (коммит `17fd602`, вариант A):
- Патч: в `lib/early-access-core.ts` добавлен экспортируемый
  `earlyAccessOwnedCachePrefix(steamId)` = `${PREFIX}getitems2:${steamId}` — литерал
  `getitems2:` теперь в одном месте; `lib/early-access.ts:28` (построение ключа) и
  `lib/auth-store.ts:460` (инвалидация) используют его → LIKE
  `…v4:getitems2:<steamId>:%` матчит реальные ключи всех настроек пользователя.
  Риск «воскресновения» при возврате к старому apiKey/региону устранён.
- Красный тест: `tests/ea-cache-invalidation.test.ts` — сеет ключ реального формата
  через `cacheSet`, зовёт `saveUserSettings(steamId, { storeCc: "DE" })` (триггер
  `invalidateUserSteamCaches`), ожидал удаление — запись выжила (до патча), теперь
  удалена. Инфраструктура: temp sqlite + `DB_ENCRYPTION_KEY`; `ensureUserSettingsRow`
  сам апсертит user, FK не мешает.
- Полный check: 454/454 + 40/40, exit 0.

### L-06 ✅ — Неограниченные module-level Map; ключ dispatcherCache содержит учётки прокси

- `lib/calendar-bridge.ts:24` — `healthCache` (ключ — сырой `bridgeUrl`);
  :62 — `feedStatsCache` (ключ `${bridgeUrl}|${feedToken}`) — записи переживают
  ротацию/ревокацию токена вечно, TTL только при чтении (:32, :72).
- `lib/proxy.ts:32` — `dispatcherCache`; ключ = `${proxySettingsToUrl(settings)}|${settings.scheme}`
  (:101-103), а `proxySettingsToUrl` (:67-73) встраивает `username:password@` →
  в ключе процесса живут учётки прокси, записи не Evict-ятся и не закрываются.
- Влияние: ограничено числом юзеров, но долгоживущий процесс накапливает мёртвые записи
  и credential-bearing строки.
- Тест: чистые unit-тесты на eviction-политику после extraction (LRU/cap).
- Решения: A) Cap/LRU для всех трёх Map + хэшировать ключ dispatcherCache (без plaintext credentials).

✅ Закрыто (коммит `f24a3f2`, вариант A):
- Патч: новый `lib/lru-map.ts` — `LruMap<K,V>` с cap (clamp ≥1), LRU-порядок
  (get/set refresh recency), `onEvict`-колбэк; применён ко всем трём кэшам:
  `dispatcherCache` (cap 64, при evict — graceful `dispatcher.close()`),
  `healthCache` и `feedStatsCache` (cap 256, TTL-при-чтении сохранён).
  Ключ `dispatcherCacheKey` теперь `sha256(proxySettingsToUrl(settings))` (экспортирован)
  — plaintext-учётки прокси больше не попадают в ключи процесса.
- Тесты: `tests/lru-map.test.ts` — 6 чистых unit-тестов eviction-политики
  (вытеснение LRU, onEvict ровно один раз, refresh recency, delete/clear без onEvict,
  clamp cap). `tests/proxy-dispatcher-key.test.ts` — ключ не содержит логин/пароль/hostname,
  стабилен, разделяет разные учётки/хосты/схемы.
- Полный check: 463/463 + 40/40, exit 0.

### L-07 ✅ — Правки manual-даты не инвалидируют кэш; reconcile может отставать до 24 ч

- `app/api/release-date/route.ts` POST/DELETE → `setManualReleaseDate`/`removeManualReleaseDate`
  (`lib/manual-release-dates.ts:50,95`) трогают только БД. Для отображения безопасно
  (merge post-cache), но `reconcileManualReleaseDates` зависит от `getEarlyAccessStatusBatch`,
  записи которого кэшируются 24 ч (`lib/early-access-getitems.ts:14 GET_ITEMS_TTL_MS`,
  unknown-state 10 мин :15).
- Сценарий: после выхода игры из Early Access manual-дата может прожить после реального
  релиза до 24 ч, пока reconcile не заметит.
- Тест: fake clock + cached status.
- Решения: A) Инвалидировать EA-status кэш при правке manual-даты. B) Принять TTL-задержку
  и задокументировать (дизайн-inherent).

✅ Закрыто (коммит `c77eca1`, вариант A):
- Патч: в `lib/early-access-getitems.ts` экспортирован
  `invalidateEarlyAccessStatusCache(storeCc, appid)` (точечный `deleteCacheByExactOrPrefix`
  ключа `earlyaccess:getitems:v3:<cc>:<appid>`); POST и DELETE `/api/release-date`
  вызывают его после успешной записи, cc резолвится `earlyAccessStoreCc(session.storeCc)`.
  Инвалидация сознательно на уровне route, а не внутри `setManualReleaseDate`:
  reconcile сам вызывает `setManualReleaseDate` при подмене даты (manual-release-dates.ts:127)
  и гнал бы кэш после каждой подмены → лишний трафик к Steam.
- Остаточный (inherent) лаг: сценарий «никто не редактировал, игра вышла из EA, кэш stale»
  по-прежнему лагает до 24 ч TTL — это цена рейт-лимита Steam-запросов; лаг временный
  и self-healing (кэш истекает → reconcile подменяет manual-дату фактической).
- Тест: `tests/release-date-ea-invalidation.test.ts` — сеит ключ реального формата через
  `cacheSet`, зовёт POST/DELETE route (session-stub расширен опциональным `storeCc`),
  ассертит удаление записи; юзер сидируется `saveUserSettings` (FK на users).
  Красный подтверждён через stash патча: 2/2 fail без него, 2/2 pass с ним.
- Полный check: 465/465 + 40/40, exit 0.

### L-08 ✅ — Trailing slash не срезается в URL ingest/revocation (латентно)

- Срезается: `lib/calendar-bridge.ts:37` (`bridgeUrl.replace(/\/+$/, "")` для `/healthz`), :79.
- НЕ срезается: :161 и :208 — `` `${deployment.bridgeUrl}/ingest` ``.
- Bridge матчит пути точно (`bridge/lib/handler.mjs:228-236`: `pathname === "/ingest"`);
  `//ingest` → 404, тогда как `/healthz` (со срезанием) успешен → UI показывает «online»,
  а pushes вечно падают.
- Сейчас недостижимо: `bridgeUrl` пишется только из `deployBridge` как
  `https://${normalizeBridgeDomain(...)}` (`bridge-deploy.ts:398`; writers: `app/actions/bridge.ts:126,228`),
  без trailing slash. Robustness/consistency.
- Тест: сохранить URL с trailing slash, ассертить цель push.
- Решения: A) Нормализовать `bridgeUrl` при записи + defensive-срезание в :161/:208.

✅ Закрыто (коммит `96bb314`, вариант A):
- Патч: новый `lib/bridge-url.ts` — `normalizeBridgeUrl` (трим trailing slash) и
  `bridgeEndpointUrl(bridgeUrl, path)`. `saveBridgeDeployment` (bridge-store.ts,
  единственный choke point записи) нормализует URL при записи; все четыре места
  конструирования в `lib/calendar-bridge.ts` (/healthz, /ingest/stats, push :167,
  revocation :214) используют `bridgeEndpointUrl` — defensive-срезание на чтении
  прикрывает уже грязные строки в БД.
- Тест: `tests/bridge-url-normalization.test.ts` — unit на хелпер; запись с trailing
  slash → `getBridgeDeployment` чистый (юзер сидируется `createDbSession`, FK);
  грязная строка через прямой SQL UPDATE + fetch-стаб → `notifyBridgeRevocation`
  шлёт ровно `https://bridge2.example.test/ingest` (без `//`); source-ассерт: сырых
  шаблонов `` `${deployment.bridgeUrl}/ingest` ``/`bridgeUrl.replace` не осталось,
  ≥4 вызовов `bridgeEndpointUrl`. Красный подтверждён stash'ом обвязки: 3/4 fail.
- Полный check: 469/469 + 40/40, exit 0.

### L-09 ✅ — Тихий отказ POST при дропе

- `components/DayDropZone.tsx:73-83` — обработка ответа только `if (response.ok) router.refresh();`;
  нет `catch`, нет error state. При 401/network failure ничего не происходит, юзер без
  фидбека (и затем может сработать delete-путь H-01/M-01).
- Тест: DOM-only (jsdom) или extraction + source assertion.
- Решения: A) Показывать ошибку (toast/error state) и не триггерить удаление.

✅ Закрыто (коммит `90d7b9b`, вариант A, extraction + source assertion — jsdom в
зависимостях нет):
- Патч: новый `components/day-drop-save.ts` — `DragGamePayload` +
  `postDroppedReleaseDate(game, iso): Promise<boolean>` (внутренний try/catch,
  сетевой throw → false, без unhandled rejection). `DayDropZone` использует хелпер:
  `dropError` state + inline-баннер `role="alert"` (красный, absolute bottom ячейки —
  `.calendar-day-cell` уже `position: relative`), автоскрытие 4с, сброс на новый дроп,
  cleanup таймера на unmount; `router.refresh()` только при `ok`. `lang` прокинут из
  `CalendarGrid`; ключ `calendar.dropFailed` добавлен в оба словаря. Семантика
  `markDropHandled` не тронута — failed-дроп не триггерит delete-путь H-01/M-01.
- Тест: `tests/day-drop-save.test.ts` — fetch-стаб: ok→true (+URL/method/body),
  401→false, throw→false; source-ассерты DayDropZone (хелпер, role="alert", ключ
  словаря, refresh только в `if (ok)`), CalendarGrid передаёт lang; ключ в обоих JSON.
  Красный до обвязки: 3/5 pass (helper), 2 fail (wiring/dicts). Попутно обновлены
  source-ассерты `drop-during-saving.test.ts` и `drag-drop-self-cell.test.ts` под
  перенос fetch в хелпер (интент сохранён: POST по-прежнему происходит, guard-порядок
  markDropHandled → self-cell → save не изменился).
- Полный check: 474/474 + 40/40, exit 0.

### L-10 ✅ — ModalOverlay: disabled-контролы в focus trap; Escape во время IME-композиции

- `components/ModalOverlay.tsx:6` — `FOCUSABLE_SELECTOR = 'a[href], button, [tabindex]:not([tabindex="-1"])'`
  — включает disabled-кнопки (нет `:not([disabled])`) → Tab может попасть на disabled
  контрол / выйти из диалога, пока blacklist/save disabled.
- :38 — Escape закрывает модалку без проверки `isComposing` (IME).
- aria-modal="true" присутствует (:80) — старый пункт «нет aria-modal» отклонён.
- Тест: DOM-only; selector-часть — source-string assertion.
- Решения: A) Добавить `:not([disabled])` в selector + пропускать Escape при `e.isComposing`.

✅ Закрыто (коммит `2ede5c8`, вариант A):
- Патч: `FOCUSABLE_SELECTOR` → `button:not([disabled])` (trap больше не считает
  disabled-кнопку first/last: Tab с последнего *реально* фокусируемого элемента
  больше не уходит из диалога, а `last.focus()` не becomes no-op'ом); в `onKeyDown`
  первым делом `if (e.isComposing) return;` — Escape/Tab во время IME-композиции
  принадлежат IME (Escape отменяет композицию, а не закрывает модалку и не съедает
  введённое).
- Тест: `tests/modal-overlay-a11y.test.ts` — source-assertions (jsdom нет, .tsx с JSX
  strip-types не импортируется): selector содержит `button:not([disabled])`;
  `if (e.isComposing) return;` стоит до ветки Escape. Красный до патча: 0/2.
- Полный check: 476/476 + 40/40, exit 0.

### L-11 ✅ — Неверный i18n-ключ при неудаче сохранения даты

- `components/GameModal.tsx:209` — `{dateState === "failed" ? t("modal.blacklistFailed") : t("modal.saveReleaseDate")}`.
  Строки generic («Failed»/«Не удалось»), влияние косметическое, но ключ чужой — сломается,
  когда любое из сообщений специализируют.
- Тест: i18n-скан (все `t("modal.*")` в компонентах существуют и семантически свои) —
  расширить `tests/i18n-parity.test.ts`.
- Решения: A) Добавить отдельный ключ `modal.dateSaveFailed` в en/ru.

✅ Закрыто (коммит `824009b`, вариант A):
- Патч: новый ключ `modal.dateSaveFailed` («Date not saved»/«Дата не сохранена» —
  конкретика вместо generic «Failed», заодно UX-улучшение); `GameModal.tsx:209`
  переключён на него; легитимное использование `modal.blacklistFailed` (:245/:248,
  title/текст blacklist-кнопки) не тронуто.
- Тест: `tests/i18n-parity.test.ts` расширен двумя тестами: (1) скан всех
  `t("modal.*")` во всех `.tsx` компонентов — каждый ключ существует в обоих
  словарях (страж от будущих опечаток/удалений); (2) семантическая — кнопка сохранения
  даты обязана использовать `modal.dateSaveFailed` и не обязана заимствовать
  `modal.blacklistFailed`. Красный до патча: 1/4 fail (семантический), скан-страж
  зелёный (текущие ключи валидны).
- Полный check: 478/478 + 40/40, exit 0.

### L-12 ✅ — Мёртвые i18n-ключи

- Ноль ссылок вне `i18n/` (проверено `rg --fixed-strings`): `calendar.prev`, `calendar.next`,
  `calendar.bridge.status.title`, `calendar.bridge.status.error`.
- ВАЖНО: `calendar.daysUntilRelease` / `calendar.releasesToday` — ЖИВЫЕ
  (используются в `lib/release-countdown-core.ts` ← `lib/home-stats.ts`). Не удалять.
  Динамические семейства `calendar.bridge.flash.*` (19 ключей) и `error.*` (4) — тоже живы.
- Тест: расширить `tests/i18n-parity.test.ts` сканом unused-ключей.
- Решения: A) Удалить 4 мёртвых ключа из en/ru (parity-тест应保持 зелёным).

✅ Закрыто (коммит `29483ea`, вариант A + согласованное расширение объёма):
- Патч: удалено **5** мёртвых ключей из en/ru — 4 из карточки
  (`calendar.prev`, `calendar.next`, `calendar.bridge.status.title`,
  `calendar.bridge.status.error`) + `onboarding.steamAccount`, найденный сканом
  (нуль ссылок вне i18n/; пользователь подтвердил удаление всех 5). Живые динамические
  семейства не тронуты: `calendar.bridge.flash.*` (CalendarSubscriptionMenu.tsx:102),
  `error.*` (CalendarFeed.tsx:154), `calendar.daysUntilRelease`/`releasesToday`
  (release-countdown-core.ts), `settings.language.*`, `theme.*`, `openid.*`.
- Тест: `tests/i18n-parity.test.ts` расширен сканом «no dictionary key is dead»:
  рекурсивный сбор всех .ts/.tsx из components/+app/+lib, литеральный поиск
  `"${key}"` + whitelist динамических префиксов из template-literals
  `` `prefix.${...}` `` (regex по исходникам). Красный до удаления: 4/5 pass,
  scan-тест падает со списком 5 ключей.
- Полный check: 479/479 + 40/40, exit 0.

### L-13 ✅ — Production-dead экспорты (ссылаются только тесты)

- `lib/calendar.ts:160` — `parseISO` (ссылки: `tests/calendar.test.ts` + определение).
- `lib/aggregate-cache.ts:116` — `upcomingCacheKeyFromContext` (tests + определение).
- `lib/steam-rate-limit.ts:66` — `resetSteamStoreRateLimitState` (tests + определение).
- `lib/app-details-retry.ts:178` — `resetAppDetailsRetry` (tests + определение).
- НЕ мёртвые (проверено, старый пункт отклонён): `releaseCountdownText`/`localTodayISO`
  (`lib/release-countdown-core.ts`) — используются в `lib/home-stats.ts`.
- Тест: grep-ассерт в CI-стиле репо (опционально).
- Решения: A) Удалить экспорты (и подправить тесты, покрывавшие их напрямую, если
  поведение покрыто иначе). B) Оставить как test-only seam, пометить комментарием.

✅ Закрыто (коммит `4eba095`, вариант C — гибрид, подтверждён пользователем):
- Патч: удалены `parseISO` (lib/calendar.ts — функция была мертва полностью, не
  использовалась даже внутри модуля) и `upcomingCacheKeyFromContext`
  (lib/aggregate-cache.ts — избыточная обёртка; продакшн строит ключ через
  `upcomingCacheKey`). `resetSteamStoreRateLimitState` и `resetAppDetailsRetry`
  оставлены как test-only seams (чистят модульное состояние между тестами — удаление
  сломало бы изоляцию) и помечены комментариями `// test-only seam`.
- Тесты (по требованию пользователя: до/после + валидность + «другие части не
  затронуты»): новый `tests/production-dead-exports.test.ts` — 4 теста: два guard'а
  на удаление (source), guard на сохранение+маркировку seams, runtime-валидность
  (namespace-импорты: удалённые символы отсутствуют, живые — функции). Красный до
  патча: 0/4. Миграции: `tests/aggregate-cache.test.ts` — 20 вызовов переведены на
  `upcomingCacheKey` через хелперы `keyFor`/`keyFromContext` (байт-в-байт та же
  формула ключа: `shortHash(null|undefined) === "none"`); `tests/calendar.test.ts` —
  убраны 3 ассерта мёртвого `parseISO` (живые `startOfMonthUTC`/`shiftMonth`
  сохранены); **`tests/auth-render.test.mjs`** — найден падением полного check
  (scan по `*.ts` его пропустил!): импорт+вызов переведены на `upcomingCacheKey`.
- Полный check: 483/483 + 40/40, exit 0 (включая test:auth:render — «другие части не
  затронуты» подтверждено).
- Заметка для L-14: `docs/CODE_OVERVIEW.md:638` всё ещё перечисляет `parseISO` в
  экспортах lib/calendar.ts — править в карточке L-14.

### L-14 ✅ — docs/CODE_OVERVIEW.md устарел (проверенные утверждения)

Верифицированный список расхождений с HEAD `dc5aa0b`:

| Doc line | Устаревшее утверждение | Реальность |
|---|---|---|
| 217-218 | GET/POST release-date без `releaseTime` | Роут принимает `releaseTime` (`app/api/release-date/route.ts:28,35-38`) |
| 308 | dark mode через `prefers-color-scheme` | Прежде всего класс-базисный (`app/globals.css:3`), media query — fallback (:94) |
| 338, 431 | Subscription открывает общий `ModalShell` | `CalendarSubscriptionPopover` (`CalendarSubscriptionModalTrigger.tsx:87-91`) |
| 343 | `CalendarExportButton` всегда на `/calendar` | Только внутри `SubscriptionLinks.tsx:53,88` |
| 416 | `ModalShell` используется subscription-модалкой | Используется WishlistDiscountsModal/AccountStatsButton/EarlyAccessBlacklistButton |
| 475-476 | CalendarFeed вызывает collectUpcoming + reconcile/merge напрямую | Вызывает `loadCalendarFeedData` (`CalendarFeed.tsx:81`); props `bgExperimental`/`tz` не документированы |
| 528 | CalendarGrid принимает `year`/`month1` | Props: `lang/grid/byDate/tz/monthLabel/weekdays/nav` (`CalendarGrid.tsx:25-33`) |
| 590 | drag payload `{appid, name, headerImage}` | Также `releaseDate` (`GameCard.tsx:129`); dragend-delete без упоминания guards |
| 601 | «createPortal in GameCard» | Портал в `ModalOverlay.tsx`; `tests/game-card-split.test.ts:31` ассертит его отсутствие в GameCard |
| 617 / 875 | `upcoming:v5:` / `upcoming:v6:` | Фактически `upcoming:v8:` (`lib/aggregate-cache.ts:6`) |
| layout (317-319) | Layout рендерит Header + wishlistTotal + footer | `TimezoneSync` (:43) + `AppHeader` (:46); footer нет; wishlistTotal во `AppHeader.tsx:26-30`; `AppHeader`/`TimezoneSync`/`HeaderSkeleton` в доке отсутствуют |
| 357 | theme radios: light/dark/system | 4 опции, incl. `lightExperimental` (`app/settings/page.tsx:103-106`) |
| 379 | В Header есть language switcher | Переехал на settings (`app/settings/page.tsx:71`) |
| 546 | TBDSection rows | `singleColumn ? games.length : Math.ceil(games.length / 2)` (`TBDSection.tsx:16`) |
| 562 | YearOnlySection rows /4 | `/ 5` (`YearOnlySection.tsx:18`) |
| 1006 | «40 bridge tests» | 42 `it(` (перепроверить точный счёт перед правкой) |

- Тест: можно зафиксировать test-ассертами на актуальные prop-имена/кэш-префиксы.
- Решения: A) Обновить документ по таблице. B) Обновить + добавить тест-фиксаторы ключевых фактов.

✅ Закрыто (коммит `7efaf6f`, вариант B):
- Патч: `docs/CODE_OVERVIEW.md` (tracked) обновлён по таблице — 15 строк; строка 1006
  «40 bridge tests» ПРОВЕРЕНА КАК КОРРЕКТНАЯ (runner `npm run test:bridge` = 40/40,
  не менял). Плюс 3 доп. устаревших места после L-01…L-13: `parseISO` в экспортах
  lib/calendar.ts (:638), отсутствовавший `upcomingCacheKeyFromHashes` (:617), секция
  DayDropZone (старое описание прямого POST; теперь `day-drop-save.ts` + error banner +
  refresh только при успехе). Новые секции: `AppHeader`, `HeaderSkeleton`,
  `TimezoneSync`, `SystemThemeSync`, `CalendarSubscriptionPopover`, `day-drop-save`.
  Также: тёмная тема классовая + `themeScript` (media query — fallback), layout =
  Suspense(HeaderSkeleton)→AppHeader без footer, release-date route: `releaseTime` в
  GET/POST + инвалидация EA-кэша, language switcher переехал в settings (добавлен
  bullet), 4 theme radios incl. `lightExperimental`, CalendarFeed props
  `bgExperimental`/`tz` + `loadCalendarFeedData` + `shiftReleaseDatesToLocal`,
  CalendarGrid props без `year`/`month1`, drag payload + `releaseDate` и guards
  (cancel/drop-handled/removable/manual), portal в `ModalOverlay` (не GameCard),
  `upcoming:v8:` (2 места), TBD `singleColumn <=8` / YearOnly `/5`, ModalShell
  consumers без subscription.
- Тест (до/после + валидность): новый `tests/docs-sync.test.ts` — 2 теста: guard
  «док не упоминает удалённые символы» (`parseISO`, `upcomingCacheKeyFromContext`,
  `upcoming:v5:`/`v6:`) + positive fix («док содержит `upcoming:v8:` и
  `day-drop-save`»). Красный до патча: 0/2; зелёный после: 2/2. Все факты таблицы
  перепроверены по коду до правки (HEAD drifted от `dc5aa0b` — строка 1006 и есть
  пример расхождения карты с реальностью).
- Полный check: 485/485 + 40/40, exit 0 — «другие части не затронуты» подтверждено.

---

## Отклонено при перепроверке (старые «находки», не подтвердились)

1. «DayDropZone вызывает `setGameReleaseDate` и теряет дату» — символа `setGameReleaseDate`
   в репо НЕТ (grep пуст). Реальная проблема дропа — H-01/M-01, другой механизм.
2. «release-date: all — 10 релизов, а не 3» — такой логики в роуте нет.
3. «Enter в GameModal триггерит Remove from calendar» — `<form>` нет, все кнопки `type="button"`.
4. «ModalOverlay без aria-modal» — `aria-modal="true"` присутствует (`ModalOverlay.tsx:80`).
5. «i18n ключи `calendar.daysUntilRelease`/`releasesToday` мертвы» — живы через
   `lib/release-countdown-core.ts` ← `lib/home-stats.ts`.
6. «`releaseCountdownText`/`localTodayISO` — мёртвый код» — модуль используется в `lib/home-stats.ts`.
7. «`lib/bridge-deploy-draft.ts`» — файла не существует; реальный компонент —
   `components/BridgeDeployDraftCleanup.tsx` (проблема M-08).
8. Дроп стирает сохранённый `releaseTime` — опровергнуто: роут не передаёт releaseTime,
   `lib/manual-release-dates.ts:63-72` читает и сохраняетstored-значение; `header_image`
   через `COALESCE` (`manual-release-dates-core.ts:33`).

Прочее: `docs/FRONTEND_REVIEW.md` сам устарел (цитирует `app/actions/onboarding.ts:234-244`,
хотя файл — 189 строк) — как источник ревью недостоверен.

## Проверено и признано корректным (не проблемы)

- `/api/proxy-image`: сессия обязательна, `isAllowedImageUrl` пинит `https://*.steamstatic.com`
  (`lib/image-url.ts:10-12`), редиректы ре-валидируются, есть size/type/timeout caps.
- CSRF на POST-формах: сессионная cookie `sameSite: "lax"` (`lib/session.ts:117`).
- `/api/home` bearer: токены хранятся/ищутся хэшированными (`lib/auth-store.ts:648-651`).
- `/calendar/ics`: feed token или сессия (:39-51), `x-robots-tag: noindex`.
- Revocation ordering (`app/actions/calendar-feed.ts:52-55`): read → revoke in DB →
  best-effort notify; задокументированный best-effort, приемлемо.
- Bridge store atomicity (`bridge/lib/store.mjs:26-31,50-52`): единственный
  `INSERT ... ON CONFLICT DO UPDATE` под WAL — partial-state окна нет.
- Rate limits: `bridge/lib/ratelimit.mjs` — ровно `maxRequests` на окно, off-by-one нет;
  `lib/steam-rate-limit.ts:52-57,93-107` — строгая FIFO-резервация, гонки нет.
- `bridge/lib/handler.mjs readBody`: content-length pre-check + cumulative cap корректны.
- i18n parity: 244/244 ключа, наборы identical (подтверждено `tests/i18n-parity.test.ts`).
- Порядок пайплайна release-date (collect → reconcile → merge → enrich) верифицирован
  корректным (`lib/calendar-feed-data.ts:12-24`); сама проблема M-02 — в сдвиге для ICS, не в порядке.