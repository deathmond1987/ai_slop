# Frontend Review — pages, components, cross-cutting

Review date: 2026-12-10. Scope: `app/**` (pages, layouts, server actions),
`components/**` (39 files, 23 client), `app/globals.css`, i18n dictionaries,
frontend-facing `lib/` usage. Backend `lib/` internals are out of scope
(the previous review covered them; all 9 items are fixed).

Method: three parallel deep reviews (app/, components/, cross-cutting),
every claim verified against code. Finding IDs are kept as reported:
`A*` = app/, `B*` = components/, `C*` = cross-cutting.

Tally: **70 findings — 21 medium, 43 low, 6 info, 0 critical.**
After merging duplicates (A19≡C9, A11⊂C1, B24≡C7, B5⊃C10/C11/C12): ~62 unique.

Pre-existing lint diagnostics evaluated:
- `CalendarFeedSkeleton.tsx` index-as-key: **false positive** — fixed-length
  static placeholder lists, no reordering/state; index keys are stable.
- `app/layout.tsx` `dangerouslySetInnerHTML`: **safe** — `themeScript` is a
  hardcoded constant (standard theme-flash pattern), no user input.

---

## 1. False success states (actions report success on failure)

**A1 · medium · logic · `app/actions/calendar-feed.ts:46-50`**
Token creation failure redirects with `feed=created` → green "created" flash
(`CalendarSubscriptionMenu.tsx:92-96`) although no token exists.
Fix: distinct `feed=create_failed` status + error variant.

**A2 · medium · logic · `app/actions/homepage-token.ts:15-17`**
`createHomepageApiToken` result only logged; always redirects to the "created"
flash (`settings/page.tsx:404-408`). Fix: branch on `token`, new
`homepage-token-failed` target in `SETTINGS_SAVED_TARGETS`.

**A3 · medium · logic · `app/actions/settings.ts:53-54,100`**
`ok` from `updateSessionSettings` never used; unconditional "Applied" flash
even when the DB save failed. Fix: error saved-target when `!ok`.

**A4 · medium · logic · `app/actions/onboarding.ts:234-244`**
REMOVE branch swallows `updateSessionSettings` result, always "applied".
Fix: same pattern as A3.

**A5 · medium · logic · `app/actions/settings.ts:15,34,94-95`**
Store-region "None": `normalizeSteamStoreCc("")` → `undefined` → update
skipped, yet "Applied" fires. A saved region can never be cleared via the
dropdown (only the separate Remove button works). Same skip in onboarding's
`settingsToUpdates` (`onboarding.ts:74-80`). Fix: treat present-but-empty as
explicit clear (`updates.storeCc = storeCc ?? null` keyed off `formData.has`).

**A6 · low · logic · `app/actions/settings.ts:35-40,96-97`**
Empty proxy save is a no-op but still flashes "Applied". Fix: distinguish
present-but-empty from a real save (mirror A5).

**A8 · medium · logic · `app/actions/bridge.ts:178-247`**
`redeployBridgeAction` lacks the `activeDeploys` concurrency guard that
`deployBridgeAction` has (`:84-93`) and discards `saveBridgeDeployment`
result before flashing "redeployed" (`:228,246`). Fix: same guard +
`save_failed` handling as deploy.

**B3 · medium · logic · `components/EarlyAccessBlacklistButton.tsx:52-67`**
On unblock failure `setState("failed")` replaces the ENTIRE list+selection UI
with an error paragraph; user must close/reopen the modal to retry.
Fix: separate inline `saveError` state (as `AccountStatsButton` does).

## 2. Implicit form submission

**A7 · medium · logic · `app/page.tsx:105,127-135,162-169`**
The whole onboarding UI is ONE `<form>` with 10+ submit buttons. Enter fires
the FIRST submit in tree order: sign-in for guests, language-save for
authenticated users — typed settings (e.g. API key) are silently discarded.
Settings page avoids this via one `<form>` per card. Fix: split into per-card
forms or intercept Enter per card.

## 3. Security

**B2 · medium · security · `components/BridgeDeployForm.tsx:131-132` +
`components/bridge-deploy-draft.ts:86-93`**
The SSH **private key** is written to `sessionStorage` on every keystroke
(`sshKey → privateKey` mapping at `lib/bridge-deploy.ts:417`). Secret in
client-readable storage: exposed to any XSS, survives in devtools.
Fix: keep non-secret draft fields; hold `sshKey` in component memory only.

## 4. Request & rendering performance

**A14 · medium · perf · `app/calendar/page.tsx:64-70`**
`checkBridgeHealth` + `fetchBridgeFeedStats` (2.5 s timeouts each,
`lib/calendar-bridge.ts:15,17`) are awaited BEFORE any JSX → whole calendar
first paint blocks up to ~2.5 s on cache miss; the Suspense boundary wraps
only `CalendarFeed`. Fix: move into the menu subtree / own Suspense boundary.

**A15 · low · perf · `app/calendar/page.tsx:62`**
`getBridgeEvents` always fetched but rendered only when `?bridge=` flash is
present (`CalendarSubscriptionMenu.tsx:113-115`). Fix: conditional fetch.

**A16 · medium · perf · `app/calendar/page.tsx:49-63`,
`app/settings/page.tsx:61-68`, `components/AppHeader.tsx:15-20`,
`app/layout.tsx:18-25`**
Per single render: up to ~5 uncached `getUserPreferences` DB reads
(`lib/auth-store.ts:480-493`, no `cache()`), 3 separate session resolutions
(`layout.tsx:19`, `AppHeader.tsx:15`, `requireSteamSession`), bridge
deployment row read twice (`getBridgeStatus` + `fetchBridgeFeedStats`).
Fix: wrap `getUserPreferences` / `getSteamSession` / `getBridgeDeployment` in
React `cache()` (pattern already used by `lib/calendar-feed-data.ts:12`).

**A17 · low · perf · `components/HistoryView.tsx:59` + `app/api/history/route.ts`**
History is client-fetched (`cache: "no-store"`) although the server has the
data. Fix: server-render via Suspense; keep the API route only for externals.

**B4 · medium · perf · `components/CalendarSidePanel.tsx:19,127-141`**
Polls `/api/early-access` every **1500 ms**, not gated on the visible tab
(`side === "tbd"` still polls), no backoff; panel is always mounted
(`CalendarFeed.tsx:191-198`). Race guards (`loadIdRef`/`inFlightRef`) are
otherwise correct. Fix: gate on `side === "earlyAccess"`, add backoff.

**B8 · low · perf · `components/GameCard.tsx:327`**
Grid-variant images `loading="eager"` — a month grid fetches all headers at
once (row/compact correctly lazy). Fix: `lazy`.

**B14 · low · perf · `components/HistoryView.tsx:31-44`**
`toUpcoming` allocates per game per render; grid and `GameCard` unmemoized —
search typing re-renders the whole visible grid. Fix: `useMemo` + `React.memo`.

**B16 · low · perf · `components/bridge-deploy-draft.ts:68-80`**
`getSnapshot` re-reads+JSON-parses `sessionStorage` on EVERY render
(`useSyncExternalStore`), writes stringify the whole draft (incl. key) per
keystroke, no debounce. Fix: cache parsed draft, write on notify only.

**B20 · low · perf · `components/FitBlock.tsx:45-77,104`**
`measure()` forces sync layout in a loop (up to 4 iterations), DOM probe divs
appended/removed per run (forced reflow), on every ResizeObserver tick;
height managed through TWO channels (direct `el.style.height` + React state)
that can fight. Fix: rAF-throttle, single source of height.

**B22 · low · perf · `components/ViewportMetrics.tsx:33-34,44-45`**
`MutationObserver` on the ENTIRE body subtree forces layout on any node
insertion (incl. B4's polling re-renders); `setTimeout(update, 100/500)`
timers never cleared on unmount. Fix: observe header/footer only, clear timers.

## 5. Component overload & duplication ("перегруженность")

**B1 · medium · overload · `components/GameCard.tsx` (606 lines)**
Four jobs: three near-identical card variants (`row` 202-257, `compact`
259-303, `grid` 305-352 — same anchor/image/onClick/portal boilerplate ×3),
`PriceText` (40-63), inline ~250-line `GameModal` (355-606), ad-hoc store
hooks (15-23). Imported by 7 components. Fix: extract `GameModal` (via
`ModalShell`) + `PriceText` + shared `GameCardShell`; target ~250 lines.

**B5 · medium · duplication · multiple files**
Copy-pasted shells: `GameModal` (GameCard.tsx:409-421) reimplements
portal+Escape+backdrop that `ModalShell.tsx:30-116` already solves (with
focus trap); `CalendarSubscriptionPopover.tsx:16-33` ≡
`CalendarBridgeStatusPopover.tsx:31-48` outside-click/Escape effects;
`PendingSubmitButton` ≡ `BridgeDeploySubmitButton` (only `pendingLabel`
differs); spinner class blob repeated 5× (PendingSubmitButton:21-24,
BridgeDeploySubmitButton:21-24, WishlistPriceCounter:189-202,
CalendarSidePanel:164-167); active/inactive class triplets ×3
(CalendarSidePanel:51-54, CalendarViewToggle:24-27,
CalendarSubscriptionMenu:86-89); `SkeletonBlock` defined twice identically
(CalendarFeedSkeleton:3-5, CalendarPageSkeleton:4-6).
Fix: `Spinner`, `useDismiss(ref,onClose)` hook, one submit button, shared
class constants, hoist `SkeletonBlock`.

**C10 · medium · duplication · `TBDSection.tsx:16-22` ≡
`EarlyAccessSection.tsx:37-46`** (and `YearOnlySection` a third variant).
Fix: one parameterized section renderer.

**C13 · low · duplication · `app/actions/bridge.ts:29-38` ≡
`app/actions/calendar-feed.ts:14-24`** (`monthFromFormData`/`viewFromFormData`);
month label `${monthName(lang,m)} ${year}` in 4 places (CalendarFeed.tsx:108,170,
MonthNav.tsx:12-14, HistoryView.tsx:137). Fix: shared helpers in lib.

**C14 · low · duplication · `app/globals.css`**
Settings block (:376-543) ≡ onboarding block (:684-822, prefix-swapped);
`.wishlist-modal-cards` (:1566-1607) ≡ `.release-month-cards`
(:1526-1564,:1661-1674). Fix: shared selectors.

**B13 · low · overload · `components/WishlistPriceCounter.tsx:26-41,166-177`**
7 configurable label props with English defaults + 6-deep nested ternary for
`value`. Fix: single discriminated status object mapped once.

**B25 · medium · overload · `components/CalendarSubscriptionMenu.tsx:56-324`**
324-line async server component, ~10 inline JSX fragments, duplicated notice
pairs (117-128), two full subscription branches (235-304). Also `bridgeLogBox`
renders ONLY with `?bridge=` flash — event logs invisible otherwise (intent?).
Fix: extract `BridgeStatusSection`/`BridgeActionsForms`/`SubscriptionLinks`;
decide log visibility.

**A18 · medium · architecture · `app/settings/page.tsx:97,124,165,192` vs `:236+`**
Page mixes native `form method="post"` (→ `/auth/lang`, `/theme`,
`/auth/calendar-bg`, `/auth/calendar-card-scale`) with server actions;
lang/theme cookie logic implemented THREE times (onboarding.ts:129-161 ≡
auth/lang/route.ts:13-24 ≡ theme/route.ts:36-52). Fix: standardize on server
actions or extract shared cookie/save helpers.

**A19 ≡ C9 · medium · duplication · `app/page.tsx:26-80` vs
`app/settings/page.tsx:43-81`**
`STORE_CC_REGION_OPTIONS` defined verbatim twice; saved-target sets+parsers
duplicated (page.tsx:13-24,38-41 vs settings:20-41) with a third copy of the
10 target names in `onboarding.ts:22-47`. Region-list drift = silent data
bug. Fix: single source in `lib/store-cc.ts` + shared card/field components.

**A20 · medium · architecture · `app/actions/settings.ts:56-80` ≡
`app/actions/onboarding.ts:94-127`**
Two near-identical profile-fetch blocks; both persist via `saveSteamSession`
which calls `createDbSession` (`lib/session.ts:97-101`) — minting a NEW
session row+cookie just to store displayName/avatar (old tokens stay valid
until TTL). Fix: one shared helper; persist profile via targeted update.

**C19 · low · oddity · `components/ViewportMetrics.tsx`**
Over-engineered/brittle (observers+timers+global class queries for viewport
sizing); zero tests. Verdict: replace with `matchMedia`/CSS container queries
rather than test.

## 6. i18n

**C1 (⊃ A11) · medium · `app/auth/error/page.tsx:23,25`** ("Auth error",
`reason: {reason}` — all reason labels ARE translated, these two are misses);
`components/GameCard.tsx:~407` (`Steam App ${appid}`); `components/Header.tsx:~87`
and `app/page.tsx:74` (`"Steam user"` fallbacks); `WishlistPriceCounter.tsx:26-30`
English default props (currently masked by translated labels from Header.tsx:9).
Fix: dict keys (`auth.errorTitle`, `common.steamUser`, `common.steamApp`, ...).

**C2 · low · 26 dead i18n keys** (in both dicts, unreachable): `lang.switch`,
`auth.title`, `auth.button`, `auth.logoutHint`, `auth.noSession`,
`onboarding.title`, `onboarding.optional`, `settings.apiKey.benefit`,
`settings.apiKey.saved`, `settings.storeCc.placeholder`, `settings.language.uk`,
`settings.language.kk` (Lang is only ru|en), `calendar.feed.manage/google/ics`,
`calendar.price`, `calendar.openSteam`, `calendar.loading`,
`calendar.view.grid` (toggle uses `calendar.title` — C20), `discount.title`,
`wishlist.unknownPrice`, `modal.type`, `pagination.page/prev/next`,
`error.privateProfile`. Fix: delete or wire up.

**C3 · low · no global en/ru parity test.** Parity holds (258/258) but only
bridge-prefixed keys are guarded (`tests/bridge-deploy.test.ts:504-524`).
Fix: generalize to all keys.

**C4 · low · `lib/early-access.ts:69,86,119,150,176`** pushes warning codes
(`signed_out`, `missing_steam_api_key`, `steam_api`,
`early_access_getitems_partial`, `early_access_session_failed`) that no
component ever surfaces. Fix: render via `error.${w}` banner or drop.

**B11 · low · wrong key reuse · `components/GameCard.tsx:559`**
Date-save failure shows `t("modal.blacklistFailed")` — renders OK today only
because the string is generic. Fix: dedicated `modal.dateSaveFailed`.

## 7. Client-logic edge cases

**A12 · low · `app/auth/error/page.tsx:30-32`** — "Calendar" label links to
`/` (onboarding for guests). Fix: `/calendar` or matching label.

**A13 · low · `app/layout.tsx:28` vs `components/AppHeader.tsx:16`** —
`<html lang>` resolves cookie-only (`DEFAULT_LANG` fallback) while header uses
DB preferences → can render `<html lang="ru">` with English text. Fix:
resolve session once in layout, use `getLang(session?.steamId)` everywhere.

**A21 · low · `app/actions/calendar-view.ts:20,23-28`** — month regex accepts
`2026-13`; cookie set without `secure` (siblings use
`shouldUseSecureSessionCookie`). Fix: range-checked parsing + secure flag.

**A23 · low · `app/calendar/loading.tsx:4`** — skeleton hardcodes `view="grid"`;
list/history users see a wrong-shaped skeleton. Fix: view-neutral skeleton or
read the view cookie in loading.tsx.

**B6 · low · `components/GameCard.tsx:312-316`** — grid variant's onClick
lacks the `disableNestedModal` guard present in row (211) / compact (268) →
silent no-op card if combined. Fix: same guard.

**B7 · low · `components/GameCard.tsx:170-177` + `drag-drop-state.ts`** —
drag-out removal relies on a mutable `window` global + `setTimeout(0)`; a
canceled drag can leave a stale flag suppressing the NEXT legitimate removal.
Fix: per-drag tracking (appid in dataTransfer / module var cleared on dragend).

**B10 · low · `GameCard.tsx:15-19,89,392-394` + `MonthNav.tsx:76-80`** —
THREE inconsistent "today" definitions (local `localTodayISO()`, UTC
`todayISO()`, `getUTCFullYear`); near midnight the highlight, Today-link and
countdown disagree; `today` never refreshes across midnight; countdown
appears only post-hydration (flicker). Fix: one UTC convention, one source.

**B12 · low · `components/WishlistPriceCounter.tsx:76`** — every successful
refresh closes the user's open discounts modal. Fix: close only on explicit
user action / empty result.

**B18 · low · `components/EarlyAccessBlacklistButton.tsx:20-36`** — `load()`
has no cancellation guard (setState after close); eslint-disable papers over
it. Fix: mirror AccountStatsButton's `cancelled` flag.

**B23 · low · `components/DayDropZone.tsx:51,59-67`** — `onDragLeave` fires on
child crossings (flicker); `.finally(setSaving(false))` after `router.refresh()`
can hit an unmounting cell. Fix: `relatedTarget` containment check + mounted ref.

**B26 · low · `components/HistoryView.tsx:82-84,135`** — eslint flags the
scroll-to-top effect for "more dependencies than necessary" (`activeKey`,
`query` are trigger-only, body uses just the stable ref) and index-as-key on
`months.map((monthGames, index) => <section key={index}>)`. Both are benign
in practice (months array is fixed-order), but the pattern is noisy; fix:
keep trigger-only deps with an explanatory comment or restructure, use a
month-stable key.

## 8. Dead code & unused

**A9 · low · `app/actions/bridge.ts:110-118`** — `firstInvalidCode` returns
only `"invalid_input"|undefined` → `?? "invalid_input"` dead; normalizers
never return `""` → the `!domain || !sshHost || ...` re-check unreachable.
Fix: delete 116-118, simplify 114.

**A10 · low · `app/actions/onboarding.ts:201`** — final redirect unreachable
(all 10 VALID_TARGETS handled earlier). Fix: remove or make it an
exhaustiveness `throw`.

**A22 · low · `app/calendar/page.tsx:25`** — `force-dynamic` redundant (route
already dynamic via cookies/searchParams). Fix: remove.

**B15 · low · `components/CalendarGrid.tsx:25-26`** — required props
`year`/`month1` never used; caller passes them anyway. Fix: drop.

**B24 ≡ C7 · low · unused exports** — `ThemeToggleButton.tsx:22` (`void
event.currentTarget;` no-op), `WishlistDiscountsModal.tsx:19`
(self-referential `WishlistItemEntryClient` alias), `DayDropZone.tsx:15`
(`DragGamePayload`), `BridgeDeployForm.tsx` (`BridgeDeployFormLabels`).
No console.log/debug leftovers anywhere in components/ (verified). Fix: delete.

**C6 · low · `app/globals.css`** — unused classes `.text-scale-8`,
`.calendar-day-weekday`, `.release-date-cards` (zero references;
`.calendar-subscription-trigger-status-*` IS dynamic — keep). Fix: delete.

**C8 · info · clean-audit result** — no orphaned components, no dead server
actions (all 9 wired), no orphaned `*-core` libs.

## 9. Accessibility

**B9 · low · `GameCard.tsx:409-421,143-158,418-420`** — GameModal: no initial
focus/trap/restore (ModalShell has all three); remove `<button>` nested inside
`<a>` (invalid interactive nesting); `onKeyUp` Escape is dead code (document
keydown already handles). Fix: render via ModalShell, restructure card.

**B19 · low · `ModalShell.tsx:73-116`** — no body scroll lock (GameCard's own
modal does lock); dead `onKeyUp` Escape. Focus trap/restore correct.
Fix: add scroll lock, remove dead handler.

**B17 · low · `EarlyAccessBlacklistButton.tsx:86-89`** — "Select all" lacks
`indeterminate` state on partial selection. Fix: ref-based indeterminate.

**B27 · low · `components/DayDropZone.tsx:41-51`** — eslint "event handler on
static element": the day cell is a plain `<div>` with drag handlers and no
keyboard-accessible alternative for moving a game (drag-only interaction).
Fix: acceptable for a power-user shortcut, but consider a fallback action
or documenting it; at minimum the handler belongs on a focusable element.

## 10. Test coverage

**C18 · medium · gaps** — zero tests for `ModalShell`, `ViewportMetrics`,
`HistoryView`; `GameCard` only indirectly. ViewportMetrics is the most
brittle frontend code (B22/C19) and untested. Strengths to keep:
`auth-render.test.mjs` (810 lines), `bridge-deploy.test.ts` (619),
`proxy.test.ts` + `session-never-expires.test.ts`.
Fix: simplify ViewportMetrics (C19) instead of testing it; extend parity test
(C3); pin new shells after dedup (item 6 below).

## Info-only verdicts (no action needed)

- **C15**: Tailwind 4 setup is correct (CSS-first, no config needed); the
  2048-line globals.css issue is C14/C6, not size per se.
- **C16/C17**: client/server boundary hygiene clean — all 23 client components
  import only client-safe code; `AppHeader.tsx` is `server-only`;
  `BridgeDeployForm` importing the `"use server"` module is the legit pattern.
- **"use client" assessment**: boundaries generally appropriate (every client
  file uses hooks/events/browser APIs). Note: `EarlyAccessSection`,
  `TBDSection`, `ReleaseDateList`, `YearOnlySection` are server components
  imported only by client parents → they ship in the client bundle anyway.
- **C20**: `calendar.view.grid` vs `calendar.title` in
  `CalendarViewToggle.tsx:34` — leftover key; wire or delete (low stakes).

---

## Proposed work plan (one commit per item, `npm run check` before each)

1. **Action error handling** — A1-A6, A8, B3 (false success states, redeploy
   guard, blacklist error UX).
2. **Home page forms** — A7 (per-card `<form>`, Enter does the right thing).
3. **SSH key storage** — B2 (drop privateKey from the draft store).
4. **Request performance** — A14, A15, A16 (`cache()` wrappers), A17, B4.
5. **GameCard split** — B1, B6, B8, B9, B10, B11 (~606 → ~250 lines).
6. **Shared UI primitives** — B5, C10, C11, C12, C13, B19, B17 (Spinner,
   useDismiss, one submit button, section renderer, scroll lock, indeterminate).
7. **Settings/onboarding dedup** — A18, A19/C9, A20 (single source for region
   options & saved targets, one mutation mechanism, shared profile helper).
8. **Big-component decomposition** — B25, B13.
9. **i18n** — C1/A11 (translate fallbacks), C2 (delete dead keys), C3 (parity
   test), C4 (early-access warnings decision), C20.
10. **Client-logic edge cases** — A12, A13, A21, A23, B7, B12, B18, B23,
    B26, B27.
11. **Perf/robustness micro-fixes** — B14, B16, B20, B22, C19 (ViewportMetrics).
12. **Dead code & CSS cleanup** — A9, A10, A22, B15, B24/C7, C6, C14.
13. **Tests** — C18 (pin new shells, ViewportMetrics replacement coverage).

---

## Visual regression protocol (Playwright, docker)

Цель: подтверждать отсутствие визуальной деградации после изменений
(пункты 5–13) сравнением скриншотов «до/после».

- **Harness**: `.tmp-validation/visual/` (gitignored): `shots.mjs` (базовая
  линия пункта 5), `shots-full.mjs` (полный охват приложения), `diff.mjs`
  (pixelmatch-сравнение каталогов, diff-картинки в `diff/`),
  `session-token.txt`, локальные `node_modules` (playwright-core, pngjs,
  pixelmatch).
- **Запуск** (bind-mount не работает — демон в другом namespace; только
  `docker cp`):
  ```bash
  docker create --name pw-run --network ai_slop_default \
    -e BASE_URL=http://ai_slop-app-1:3000 -w /shots \
    mcr.microsoft.com/playwright:v1.64.1-noble sh -c "node shots-full.mjs <label>"
  docker cp .tmp-validation/visual/. pw-run:/shots/
  docker start -a pw-run
  docker cp pw-run:/shots/<label> .tmp-validation/visual/
  docker rm pw-run
  node .tmp-validation/visual/diff.mjs baseline <label>   # на хосте
  ```
- **Детерминизм**: viewport 1280×800, locale ru-RU, TZ UTC; все внешние
  запросы (Steam CDN и пр.) блокируются; `/api/proxy-image` подменяется
  solid-color PNG; `animation/transition: none !important`; networkidle +
  settle-таймауты. Дрейф живых данных Steam (upcoming-кеш с soft-TTL 5 мин)
  — возможный источник ложных отличий; при сомнении перезапускать обе серии.
- **Сессия**: временная строка в `sessions` (sha256 от токена из
  `session-token.txt`) → cookie `steam_calendar_session`; после проверок удалить
  строку и токен-файл.
- **Полный baseline** (`shots-full.mjs` → `baseline/`, 24 состояния, снят на
  commit `cf078ee`): анонимные (`/`, `/auth/error?reason=invalid_sig`, 404);
  авторизованные (home-редирект, onboarding `/?entry=1` и `?saved=steam-save`,
  calendar grid/list/history × дека-2026/янв-2027/фев-2027, side=early-access,
  модалки: grid-игра, EA-игра, EA-модалка с открытым вводом даты, history,
  wishlist-модалка, settings); тёмная тема (cookie `ui_theme=dark`);
  английский (cookie `ui_lang=en`); mobile 390×844 (calendar, settings).
  View пинится cookie `calendar_view=grid` + явным `?view=` в URL — снимки
  не зависят от сохранённых настроек пользователя.
- **Дальнейшие проверки** (пункты 6–13): прогонять `shots-full.mjs <label>`
  и сравнивать с `baseline/` (`diff.mjs baseline <label>`). Отпечатки
  (htmlClass, заголовки, счётчики карточек, dialog, dateInputs) позволяют
  отличить деградацию кода от дрейфа данных Steam — при расхождении
  отпечатков перезапускать обе серии, при расхождении пикселей при равных
  отпечатках — регрессия.
- **Пункт 5** подтверждён: `before/` vs `after/` — 9/9 состояний, 0 px.