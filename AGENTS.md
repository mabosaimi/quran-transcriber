# AGENTS.md: Dev Guidelines & Invariants

Operational rules and architectural invariants for agents working in `quran-transcriber`. Keep aligned with the codebase.

## 1. Non-Negotiable Invariants

| Rule | Requirement |
|---|---|
| `pnpm-only` | Use `pnpm` exclusively. Never use `npm`, `npx`, or bare `node`. |
| `blink-audio-track` | Always call `recognition.start(currentTrack)` in `offscreen/main.ts`. Bare `recognition.start()` uses the hardware mic and breaks tab capture. |
| `webaudio-loopback` | Route tab `mediaStream` to `AudioContext.destination` via `createMediaStreamSource()`. Never use `<audio>` tags for loopback. |
| `offscreen-handshake` | Background must wait for `MSG.OFFSCREEN_READY` (5s timeout); don't rely solely on `getContexts()`. |
| `offline-first` | `loadActiveEditions()` reads only from IndexedDB (`idb-keyval`). Zero network calls during hydration. |
| `sync-render-loop` | `renderSurahFeed()` and toolbar/settings refreshes read synchronously from in-memory `activeEditions` and `cachedEditionIdsSet`. No async IDB reads on hot render paths or locale switches. |
| `blank-card-safeguard` | Arabic cannot be hidden when no translation or transliteration is active; auto-restore Arabic if all other layers are removed. |
| `w3c-bidi-isolated` | Wrap dynamic mixed-script text and compound badges (`2:255`) with `<bdi>` / `dir="ltr"`. Set direction via HTML `dir` and layout via CSS logical properties (`margin-inline-start`, `text-align: start`, etc.). |
| `least-privilege` | Keep `host_permissions` strictly scoped to `['https://api.alquran.cloud/*']`. Never use `<all_urls>`. |
| `no-inline-code` | MV3 CSP forbids inline `<script>` and inline handlers (`onclick`). Always use `addEventListener`. |
| `sw-ephemerality` | Persist background state in `wxt/storage` (`session:` / `local:`), never module-level variables. |

## 2. Verification Gate

All must pass with zero errors before finishing changes:

```bash
pnpm check      # Biome lint & format check
pnpm typecheck  # TypeScript (tsc --noEmit)
pnpm test       # Vitest unit tests
pnpm build      # WXT MV3 production build
```

## 3. Key Implementation Notes

- **Audio & NLP**: Keep the `recognition.onresult` buffer bounded to 2–3 segments so `matcher.match()` stays sub-millisecond on the Blink thread. Emit only `MSG.AYAH_MATCH` and error states across IPC (not raw interim transcripts).
- **Typography & Endonyms**: Render Quranic Arabic with `--font-mushaf` (`UthmanicHafs1Ver18.woff2`, `liga 1`, `calt 1`) via `formatUthmaniForDisplay()` while keeping clipboard copy in standard Unicode. Display language names in their native script via `getLanguageEndonym()`.
- **Instant Locale Switches**: Wrap `dir`/`lang` flips in `withInstantLayoutChange()` (`.no-transitions`) and run all DOM updates synchronously before persisting to `wxt/storage`.
- **Edition Validation**: All downloaded editions must pass `validateAndFlattenEdition()` (HTTP 200, 114 Surahs, exact ayah counts, 6,236 total ayahs).

## 4. Codebase Map

| Path | Role |
|---|---|
| `entrypoints/background/` | MV3 service worker: state machine, side panel trigger, `Alt+Shift+L`, offscreen lifecycle |
| `entrypoints/offscreen/` | Tab audio loopback, Blink `SpeechRecognition`, backoff reconnect, live matching |
| `entrypoints/sidepanel/` | Surah reader feed, toolbar (`عربي` / `Transliteration` / `Tafsir` / select), Surah picker, Settings (themes, i18n, drag-to-reorder card layers, edition manager) |
| `lib/matcher.ts` | Two-mode (tracking + IDF discovery) in-memory verse matcher |
| `lib/normalize.ts` | Arabic diacritic/letter normalization & proclitic re-attachment |
| `lib/quran-corpus.ts` | 6,236-ayah corpus loader and cached Surah accessor |
| `lib/quran-meta.ts` | 114 Surahs metadata, Meccan/Medinan split, Sajdah lookup, Arabic numerals |
| `lib/editions.ts` | Curated translations/transliterations/Tafsirs, AlQuran Cloud client, IDB cache |
| `lib/i18n.ts` | Runtime `en`/`ar` localization, DOM walker, Arabic pluralization (*Tamyīz al-'Adad*) |
| `lib/state.ts` | `wxt/storage` items & `CardLayer` order normalization |
| `lib/messages.ts` | Inter-context message contracts |
| `public/` | `data/quran.json`, `fonts/UthmanicHafs1Ver18.woff2`, `icon/{16,32,48,128}.png`, `_locales/{en,ar}/` |
