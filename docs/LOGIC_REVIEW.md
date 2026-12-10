# Ревью логики приложения

Дата: 2026-12-10. Охват: календарь/сбор данных, кэши, сессии, мост, БД, ICS-фид.
Статусы: `[ ]` не начато, `[~]` в работе, `[x]` решено, `[-]` осознанно оставлено.

## 1. Холодный рендер после простоя — нет stale-while-revalidate `[x]`

**Проблема.** Агрегат-кэш календаря живёт 5 минут (`lib/aggregate-cache.ts:7`,
`UPCOMING_CACHE_TTL_MS = 300_000`; переопределяется `UPCOMING_CACHE_TTL_SECONDS/MS`).
После простоя > TTL первый переход по месяцам промахивается по кэшу и блокируется
на полном сборе: wishlist (5–20 c) + appdetails (холодный рендер 6–38 c, см.
`timeouts.md`). UI в это время не меняется — кнопки «не реагируют». Второй клик
быстрый: первый сбор добил кэш либо дедуп `pendingUpcoming` отдал тот же промис.
Фоновый прогрев отсутствует: `pushCalendarSnapshot` вызывается только из
пользовательских экшенов.

**Детали.**
- Ключ кэша содержит UTC-дату (`upcoming:v6:<steamId>:<apiKeyHash>:<today>:<storeCcHash>`),
  поэтому «устаревшая» запись возможна только в пределах текущего дня; после полночи
  UTC первый запрос всё равно холодный.
- Временный TTL 30 c для результатов с warning `steamApi`/`noApiKey`
  (`lib/upcoming.ts:39-46`) — при сбое Steam не должен часто дёргать фоновое обновление.
- ICS-роут и bridge-push используют тот же `collectUpcoming` — выигрыш автоматический.

**Варианты решения.**
- **A. SWR (рекомендуется).** При промахе: если запись того же дня просрочена, но
  свежа по `updated_at` (жёсткое окно, напр. сутки) — отдать её сразу и запустить
  обновление в фоне (не await, дедуп через существующую pending-мапу). Схема БД не
  нужна: `cache_entries.updated_at` уже есть (`lib/sqlite.ts:23-28`); нужен вариант
  чтения без фильтра `expires_at` в `lib/cache-store.ts`.
- **B. Фоновый прогрев по таймеру.** Per-steamId таймер (образец — очередь
  `lib/app-details-retry.ts`) обновляет кэш до истечения TTL. Лечит и первый вход дня,
  но жрёт квоту Steam API в отсутствии пользователя; нужен жизненный цикл таймеров и
  ограничение «активными» пользователями.
- **C. Увеличить TTL.** Нулевая цена кода: `UPCOMING_CACHE_TTL_SECONDS` уже поддержан
  в env. Частота холодных рендеров падает, но не исчезает; данные старее.
- **D. `<Link prefetch={true}>` на кнопках месяцев.** Полный RSC-префетч при входе
  ссылки в viewport. Маскирует задержку, но удваивает серверные рендеры и зависит от
  клиентского кэша — не корневое решение.
- Рекомендуемая связка: **A** (+ опционально **C** через env).

**Риски A.** Устаревшие на несколько минут даты приемлемы для календаря; фоновое
обновление проходит через существующий rate limiter; для 30-секундного transient TTL
нужен минимум-интервал фонового обновления, чтобы не долбить Steam во время сбоя.

**Реализация (вариант A).** Реализовано без правок `cache-store.ts` и схемы БД:
- Значение агрегат-кэша завёрнуто в конверт `{v, fetchedAt, softExpiresAt, value}`
  (`lib/aggregate-cache.ts`); префикс bumped `upcoming:v6:` → `upcoming:v7:` (старые
  записи отмерятся prune'ом сами).
- В БД запись живёт жёсткое окно `UPCOMING_STALE_HARD_TTL_MS = 26 ч` (покрывает
  сутки действия ключа с датой); «мягкий» TTL (5 мин / 30 c transient) — внутри
  конверта. `expires_at` в БД остаётся жёстким дедлайном, prune не менялся.
- `loadUpcomingWithCache`: fresh → отдача; stale (просрочен мягко, но внутри жёсткого
  окна) → мгновенная отдача + фоновое обновление без await (дедуп через
  `pendingUpcoming`; ошибка фонового обновления логируется через `onRefreshError`
  → `upcoming.cache.refresh_failed`, stale остаётся до следующего навигационного
  ретрая); miss → прежний блокирующий сбор.
- Минимальный интервал для transient-TTL не нужен отдельным механизмом: фоновое
  обновление запускается только по факту навигации, частота ретраев при сбое Steam
  не выше прежней (раньше каждая навигация после 30 c блокировалась на полном сборе).
- Прямые читатели кэша поправлены: `lib/wishlist-total-cache.ts` (head-тотал теперь
  мгновенно отдаёт stale-агрегат вместо `not_cached` → холодного сбора;
  `clearWishlistTotalCaches` разворачивает конверт для сбора appid).
- Тесты: `tests/aggregate-cache.test.ts` (+4 SWR-кейса: fresh без ретрая,
  stale+дедуп фонового обновления, ошибка ретрая, работа без pending-мапы),
  сиды конвертов в `tests/wishlist-total-cache.test.ts` и
  `tests/auth-render.test.mjs`. `npm run check` — полностью зелёный.
- Ограничение: первый вход нового UTC-дня по-прежнему холодный (ключ содержит дату);
  для этого нужен вариант B (фоновый прогрев).

## 2. Root layout блокирует навигацию `[x]`

**Проблема.** `app/layout.tsx:33-47` делает dynamic-чтения на каждый переход
(cookies/БД/`getWishlistTotalForSession`). По докам Next
(`node_modules/next/dist/docs/01-app/01-getting-started/06-fetching-data.md:168`)
layout с uncached-данными блокирует навигацию без fallback loading.js. Сейчас чтения
быстрые (БД/кэш), но при подтормозившей БД навигация замерзает без скелетона.
`generateMetadata` повторно дёргает `getSteamSession`.

**Возможное решение.** Вынести тяжёлые/dynamic части layout в components с собственным
Suspense; оставить layout статичным.

**Реализация (вариант A).**
- Новый `components/AppHeader.tsx` (server component): все dynamic-чтения
  (`getSteamSession`, полный `getLang(session?.steamId)`, `getUserPreferences`,
  `getWishlistTotalForSession` через `runWithProxyContext`) и рендер `<Header>`.
- Новый `components/HeaderSkeleton.tsx`: fallback — реальные title/nav/версия/
  `ThemeToggleButton` + pulse-плейсхолдеры для счётчика и аватара (минимальный CLS).
- `app/layout.tsx`: в critical path остались только дешёвые cookie-чтения
  (`getLang()` без steamId для `<html lang>`, `getThemePreference()` для класса);
  `<Suspense fallback={<HeaderSkeleton/>}><AppHeader theme={theme}/></Suspense>`;
  инлайн-стиль `--calendar-card-scale` на `<html>` убран — переменная теперь
  стримится из AppHeader через `<style>:root{...}</style>` (дефолт 0% → factor 1.2
  совпадает с CSS-дефолтом, у дефолтных пользователей визуальной разницы нет;
  у пользователей с кастомным масштабом коррекция приходит со стримом шапки).
- `<html lang>` теперь cookie-only: edge-кейс «prefs.lang задан, но cookies нет»
  даёт дефолтный lang документа (текст шапки при этом полный — AppHeader считает
  `getLang(session?.steamId)` с prefs-фолбэком).
- `generateMetadata` не тронут (тоже зовёт `getSteamSession`, но metadata не входит
  в navigation-critical path; дедуп через React `cache()` сознательно не делали).
- Тесты: `header-wishlist-total.test.ts` и `calendar-card-scale.test.ts` переведены
  на ассерты по `components/AppHeader.tsx` (+ негативный ассерт, что layout больше
  не ставит `cardScaleStyle`). `npm run check` — полностью зелёный.

## 3. ICS-фид по токену теряет proxy и storeCc `[x]`

**Проблема.** `app/calendar/ics/route.ts` (`sessionFromFeedToken`) строит сессию без
`proxyUrl` и `storeCc`: фид делает отдельный полный сбор (другой ключ кэша `...:none`),
без пользовательского прокси — в блокатируемых регионах wishlist-часть деградирует.
`lib/calendar-bridge.ts:119-131` (`sessionFromProfile`) тоже дропает `storeCc`, но
сохраняет прокси через `runWithProxyContext` — несогласованно.

**Возможное решение.** Пробрасывать `storeCc`/`proxyUrl` в обе сессии; проверить, что
кэш-ключи совпадают с UI.

**Реализация (B-lite).**
- Новый общий хелпер `identifiedSessionFromProfile(data)` в `lib/auth-store.ts`
  (рядом с `getSteamSessionData`, который уже возвращает расшифрованные `storeCc`/
  `proxyUrl`): копирует все шесть полей в `IdentifiedSession`.
- `app/calendar/ics/route.ts`: `sessionFromFeedToken` строит сессию через хелпер —
  `runWithProxyContext(session.proxyUrl, ...)` получает реальный прокси (wishlist в
  блокатируемых регионах больше не деградирует), а `upcomingCacheKey` считает тот же
  `storeCcHash`, что и UI-путь (`requireSteamSession`) → фид переиспользует тёплый
  кэш вместо отдельного полного сбора.
- `lib/calendar-bridge.ts`: локальная `sessionFromProfile` удалена, используется тот
  же хелпер — несогласованность устранена, `storeCc` больше не дропается ни в одном
  пути сборки сессии из БД.
- Инвалидация не сломана: `invalidateUserSteamCaches` чистит по префиксу
  `${UPCOMING_CACHE_PREFIX}${steamId}` — все варианты ключей с любым `storeCc`.
  Устаревшие записи со «старых» ключей отживут TTL (26ч) сами.
- Cookie-путь (`requireSteamSession`) не менялся — он уже пробрасывает `storeCc`/
  `proxyUrl`.
- Тесты: новый `tests/ics-session-profile.test.ts` — юнит-тесты хелпера (полный
  набор полей, терпимость к отсутствующим настройкам) + исходник-ассерты, что оба
  пути сборки используют общий хелпер. `npm run check` — полностью зелёный.

## 4. Любая ошибка wishlist помечается «приватным» `[x]`

**Проблема.** `lib/upcoming.ts:95-103`: catch ставит `wishlistPrivate=true`,
`wishlistStatus="private"`, warning `wishlistHidden` при любом таймауте/сетевой ошибке.
Пользователь видит «wishlist приватный» вместо «не удалось загрузить». Различение
private/failed есть в `initializeCandidatesFromWishlist`, но catch-путь его обходит.

**Возможное решение.** В catch — status `"failed"`/warning `wishlistFailed` (как при
`status === "unknown"`), private только при явном приватном ответе.

**Реализация (A+B).**
- **A (честная маркировка).** Catch вокруг `fetchWishlist` в `lib/upcoming.ts` больше не
  помечает вишлист приватным: ставит `wishlistStatus="unknown"` и warning
  `wishlistFailed` (`wishlistPrivate` остаётся `false`). Обоснование: private
  определяется внутри самого `fetchWishlist` (`isPrivateApiResult`, `status:"private"`
  в результате), поэтому кидающееся исключение — временная/неожиданная ошибка, а не
  приватность. UI теперь показывает «не удалось загрузить» вместо «вишлист приватный».
- Побочный эффект: `aggregateWishlistGuardReason` (lib/wishlist-core.ts) для временной
  ошибки возвращает `wishlist_failed` вместо `wishlist_hidden` — тотал вишлиста в шапке
  больше не блокируется ложным «private» (маппинг закреплён тестами
  tests/wishlist-status.test.ts); счётчик показывает `unavailableLabel`.
- **B (короткий негативный кэш).** `wishlistFailed` добавлен в условие transient-TTL
  (`upcomingResultCacheTtl`, рядом с `steamApi`/`noApiKey`): мягкий TTL 30 c внутри
  SWR-конверта (жёсткий TTL в БД — по-прежнему 26ч). Ретрай-цикл замыкается сам:
  следующий заход отдаёт stale мгновенно и пробует пересборку в фоне, не блокируя
  запрос и не бомбя Steam ретраями в цикле.
- Добавлен ключ i18n `error.wishlistFailed` в `i18n/en.json`/`i18n/ru.json` — раньше
  его не было, и `t()` откатывался к сырой строке ключа (сопутствующий предсуществующий
  баг: обычный unknown-путь тоже пушил warning `wishlistFailed`).
- Тесты: новый `tests/upcoming-wishlist-failure.test.ts` (исходник-ассерты catch/TTL и
  наличие ключа в обоих словарях; поведенческий catch-путь недетерминирован — все
  внутренние сетевые ошибки `fetchWishlist` ловит сама, catch — safety-net).
  `npm run check` — полностью зелёный.

## 5. `DLC_TYPES` содержит `"dlc"`, но он исключён `[x]`

**Проблема.** `lib/upcoming-candidates.ts:18-26` и `:131`
(`type !== "dlc"`) — мёртвая запись в множестве, сбивает с толку.

**Возможное решение.** Убрать `"dlc"` из `DLC_TYPES` (условие и так его исключает)
или переименовать множество в `REMOVED_TYPES`.

**Реализация (A).** Мёртвая запись `"dlc"` удалена из множества, ставший избыточным
guard `type !== "dlc"` — тоже; множество переименовано в `REMOVED_STEAM_TYPES`
(`lib/upcoming-candidates.ts:18-25`, условие — `:130`). Поведение не изменилось:
DLC остаются в календаре (закреплено тестами `tests/upcoming-candidates.test.ts`),
удаляются только `microtransaction`/`config`/`video`/`hardware`/`music`/`series`.
`npm run check` — полностью зелёный.

## 6. Дублирование схемы БД `[x]`

**Проблема.** `docker/entrypoint.mjs` держит урезанную копию SCHEMA и устаревший
`migrateUserSettings` (только `store_cc`); `lib/sqlite.ts` — полная схема + 3 колонки
+ дропы легаси-таблиц. Сейчас совместимо (приложение мигрирует само), риск расползания.

**Возможное решение.** Entrypoint только готовит каталог/секреты, схему создаёт
приложение; либо генерировать SCHEMA из одного источника.

**Реализация (A).** Из entrypoint удалены копия схемы и `migrateUserSettings`;
остался единственный `CREATE TABLE app_settings` (нужен для session secret и
`DB_ENCRYPTION_KEY` до старта сервера). Полная схема и миграции — только в
`lib/sqlite.ts` (`openDb` исполняет их при первом обращении к БД; healthcheck БД
не касается). Тест: `tests/entrypoint-schema.test.ts` — единственный
`CREATE TABLE`, ноль индексов/`ALTER TABLE`, ни одного упоминания чужих таблиц,
secret-flow цел, `lib/sqlite.ts` — источник правды. `npm run check` — полностью зелёный.

## 7. `dbUnavailable` — навсегда `[x]`

**Проблема.** `lib/sqlite.ts:168`: после первой ошибки открытия БД ретая нет до
рестарта. Временный сбой тома на старте = приложение без БД до рестарта контейнера.

**Возможное решение.** Ретрай с backoff при следующей инициализации; либо fail-fast
(падение контейнера), чтобы оркестратор перезапустил.

**Реализация (A+C).** Вечный latch `dbUnavailable` удалён: при неудаче `openDb`
сбрасывает `dbPromise` и выставляет cooldown — экспоненциальный backoff
`dbRetryDelayMs` (5с → кап 5мин, `lib/sqlite.ts:177-179`); следующий `getDb()`
после cooldown повторяет попытку, восстановление логируется один раз
(`sqlite.open.recovered`). C-хвост: `/api/health` теперь дергает `getDb` и
отдаёт `503 {ok:false}` при недоступной БД (compose-healthcheck увидит unhealthy;
автоперезпуска это не запускает — `restart: unless-stopped` без autoheal).
Тест: `tests/sqlite-retry.test.ts` — backoff-хелпер, функциональный ретрай на
временной ошибке пути (файл-блокатор → удаление → успешное переоткрытие через
стаб `Date.now`), кэш одного инстанса, health-роут отражает БД.
`npm run check` — полностью зелёный.

## 8. Сессия не скользит `[x]`

**Проблема.** `lib/auth-store.ts:66` (`TOUCH_SESSION_SQL`) обновляет только
`last_seen_at`, не `expires_at` — жёсткий выход через 30 дней даже при активном
использовании (`SESSION_TTL_MS`, строка 26).

**Возможное решение.** Если задумано «30 дней от логина» — оставить; иначе продлевать
`expires_at` при touch (sliding session).

**Реализация (A, по решению — сессия не истекает вообще).** БД: `SESSION_TTL_MS` →
100 лет (`lib/auth-store.ts:26-27`); touch продлевает и `expires_at` — живые
старые 30-дневные сессии подтягиваются при следующем запросе, уже мёртвые
требуют одного релогина. Попутно исправлен скрытый баг: у `TOUCH_SESSION_SQL`
было 3 плейсхолдера, а аргументов передавалось 2 — node:sqlite бросал ошибку,
`runStatement` глотал её, и `last_seen_at` не обновлялся никогда. Cookie:
`SESSION_MAX_AGE` → 400 дней (browser cap, `lib/session.ts:18-21`) + новый
`proxy.ts` (Next 16: middleware → Proxy) переставляет cookie на каждый запрос —
истечение скользит с активностью.
Тест: `tests/session-never-expires.test.ts` — сессия жива через 31 день,
touch-продление legacy-строки (poll до detached-обновления), имя cookie
синхронно между `lib/session.ts` и `proxy.ts`. `npm run check` — зелёный.

## 9. Мелочи `[ ]`

- `lib/app-details-retry.ts:275`: задержка ретрая считается от `now` — начала обработки
  очереди, а не текущего момента; при долгой очереди элементы становятся «сразу
  должными» (всплеск).
- `lib/steam-rate-limit.ts:124-137`: `registerSteamStoreFailure` блокирует store-host
  и при обычном сетевом обрыве (status=undefined) — один hiccup = cooldown на все
  appdetails. Возможно, задумано.
- `app/calendar/page.tsx:32-45`: `CalendarUpcomingCount` дублирует логику подсчёта из
  `CalendarFeed` (может разойтись с гридом); `reconcileManualReleaseDates` выполняется
  дважды на рендер.
- `app/calendar/page.tsx:47-58`: `parseMonth` не ограничивает год (`0000-01`,
  `99999-01` проходят).
- `lib/wishlist.ts:270` vs `:277`: joiners in-flight промиса получают результат без
  обёртки `withWishlistStatus`.

## Проверено и проблем нет

- Гонки pending-маг (`aggregate-cache`, `cached-dedupe`, `wishlist`): окно
  cacheGet→pending.get→set синхронно, дублей фабрики нет.
- `getAppDetails` не реджектится (ошибки по-appid) — отсутствие catch в
  `lib/upcoming.ts:204` безопасно.
- Пул слотов appdetails (`lib/steam.ts:106-131`) — без дедлоков/голодания.
- `steamAppDetailsMaxAttempts` соответствует фактическому числу попыток.
- Редатция секретов/steamid в логах (`lib/debug.ts`), токен фида не логируется.
- Парсинг дат (включая русские префиксы месяцев), сортировка `buildUpcomingList`,
  `process-singleton` через `Symbol.for` — корректны.
- `.calendar-bg-layer` имеет `pointer-events: none` — клики не перехватывает.