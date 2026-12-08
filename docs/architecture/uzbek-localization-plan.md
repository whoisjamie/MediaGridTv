# Full Uzbek Language Support — Implementation Plan

Status: proposed · 2026-07-05

## 1. Where we already are

The data model was built trilingual from day one, so this is mostly a UI-layer effort:

| Layer | Current state |
| --- | --- |
| Database | `Video.titleUz/titleRu/titleEn` (En required, Uz/Ru optional), same for descriptions; subtitles and audio tracks carry a `language` field |
| Shared packages | `@mediagrid/domain-types` exports `supportedLanguages` (`en`, `ru`, `uz`); `@mediagrid/localization` has `pickLocalizedText()` with fallback order `uz → ru → en` |
| Backend API | Serves all three title/description fields; no per-device language preference yet |
| Admin web | Hardcoded English UI; video forms edit only the English title/description |
| Android TV app | Hardcoded English strings in composables |
| TV web apps (webOS/Tizen) | Hardcoded English status screens |
| Design references | Both .dc.html demos already show the target UX: EN/RU/UZ switcher in the admin topbar, trilingual UZ/RU/EN tab editors, full uz/ru/en UI dictionaries in the TV demo |

Script decision: modern Uzbek Latin (`uz`/`uz-Latn`). Cyrillic Uzbek is out of scope unless requested.

## 2. Phases

### Phase A — Contracts and content editing (backend + admin, ~1 slice)

1. Add `preferredLanguage` (`en | ru | uz`, default `uz`) to `Device` (and optionally a branch-level default). Deliver it in `GET /api/v1/device/config`; editable via admin device PATCH and a `SET_LANGUAGE` device command.
2. Admin video editor: trilingual tab editor (UZ / RU / EN) for titles and descriptions, mirroring the design's "Localized titles & descriptions" tabs. Same for playlist names.
3. Validation: EN remains required (fallback anchor); UZ/RU optional with a "missing translation" indicator in the library table.

### Phase B — Admin web UI localization (~1 slice)

1. Add a `src/i18n.ts` dictionary module (plain typed objects `en/ru/uz`, no library needed at this size) plus a React context with `t(key)` and `useLanguage()`.
2. EN / RU / UZ switcher in the sidebar footer (design places it in the topbar chips); persist in `localStorage`.
3. Localize dates/numbers with `Intl.*` using `uz-UZ`, `ru-RU`, `en-US`.
4. Table/metric labels, nav, forms, empty/error states move to dictionary keys. Status enum labels get localized display names (stored values unchanged).

### Phase C — Android TV app (~1 slice)

1. Extract strings to `res/values/strings.xml` + `values-uz/` + `values-ru/` (resource qualifiers give system-locale support for free).
2. In-app override: language in DataStore, exposed as a `LocalStrings`-style CompositionLocal; default comes from `preferredLanguage` in device config, falling back to system locale.
3. Port `pickLocalizedText` to Kotlin (`LocalizedText.pick(preferred)`) for video titles/descriptions once the catalog UI lands.
4. Layout QA: Uzbek/Russian strings run 10–25% longer than English — verify the 1080p column budgets (registration/pending states) still fit.

### Phase D — TV web apps (webOS/Tizen) (~0.5 slice)

1. Shared dictionary in `@mediagrid/tv-web-core` (same keys as the TV design demo's `i18n` object — it already contains complete en/ru/uz translations that can be lifted directly).
2. Language selection persisted via the platform private-storage adapter; honors `preferredLanguage` from device config.

### Phase E — Playback content (~0.5 slice)

1. Subtitle defaults per language (if viewer language is `uz`, auto-select the `uz` subtitle track when present) — subtitle metadata already exists.
2. Audio-track selection rule mirrors subtitles when multi-audio arrives.

### Phase F — QA and rollout

1. Unit tests: fallback picker (uz→ru→en), dictionary completeness check (a test that asserts every key exists in all three locales — this replaces a heavyweight i18n framework).
2. Visual pass on all three languages at 1080p (TV) and 1440/860/520 breakpoints (admin).
3. Rollout order: A → B (admin usable in Uzbek) → C (TV) → D/E.

## 3. What we deliberately avoid

- No i18next/react-intl dependency: the string surface is small and typed dictionaries keep bundle size and complexity down.
- No per-request `Accept-Language` server negotiation: clients pick from the trilingual payload; the server stays language-agnostic.
- No Cyrillic Uzbek variant until a real requirement appears.
