# Architecture

Technical overview of Quran Transcriber's subsystems, data flow, and constraints.

## 1. Data Flow

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Side Panel
  participant SW as Background SW (MV3)
  participant OS as Offscreen Document
  participant Blink as Blink SpeechRecognition
  participant Store as wxt/storage

  User->>UI: Click "Start Listening"
  UI->>SW: MSG.START_CAPTURE
  SW->>Store: captureState = 'starting'
  SW->>OS: ensureOffscreenDocument()
  OS-->>SW: MSG.OFFSCREEN_READY
  SW->>SW: tabCapture.getMediaStreamId()
  SW->>OS: MSG.STREAM_ID
  SW->>Store: captureState = 'capturing'

  OS->>OS: getUserMedia(tab) → AudioContext loopback
  OS->>Blink: recognition.start(currentTrack)

  loop Live Recitation
    Blink-->>OS: onresult (interim / final)
    OS->>OS: matcher.match(rollingBuffer)
    alt Match Found
      OS->>SW: MSG.AYAH_MATCH
      SW->>Store: matchedAyah = enrichedMatch
      Store-->>UI: watch() → highlight & scroll
    end
  end
```

## 2. Subsystems

### Background Service Worker (`entrypoints/background/index.ts`)
- Opens the side panel on toolbar icon click (`browser.action.onClicked`) and handles the `toggle-capture` shortcut (`Alt+Shift+L`).
- Manages the capture state machine (`idle → starting → capturing → stopping → idle`) persisted in `session:` storage so it survives MV3 service worker sleep.
- Spawns the offscreen document (`reasons: ['USER_MEDIA']`), waits for `MSG.OFFSCREEN_READY` (5s timeout), enriches matches with metadata from `lib/quran-meta.ts`, and tears down cleanly on stop/tab close.

### Offscreen Audio & ASR Bridge (`entrypoints/offscreen/main.ts`)
- Captures tab audio via `getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId } } })`.
- Loops audio to `AudioContext.destination` via `createMediaStreamSource()` so the tab stays audible with no feedback.
- Passes the tab's `MediaStreamTrack` directly to Chromium's `recognition.start(currentTrack)` (ar-SA) and reconnects with exponential backoff (`1s → 16s`) on silence timeouts.
- Feeds a rolling 2–3 segment buffer into `QuranMatcher` synchronously inside `onresult`.

### Matcher & Arabic NLP (`lib/matcher.ts`, `lib/normalize.ts`, `lib/quran-corpus.ts`, `lib/quran-meta.ts`)
- Loads the bundled 6,236-ayah corpus (`public/data/quran.json`) once into memory.
- **Normalization (`lib/normalize.ts`)**: Strips tashkeel and tatweel, normalizes alef/hamza/taa marbuta/alef maqsura, and re-attaches orphaned single-letter proclitics (`و`, `ف`, `ب`, `ل`) emitted by ASR.
- **Two-mode matching**:
  - *Tracking mode*: Evaluates the local neighborhood (`[-1, 0, +1, +2]`) with recency-weighted scoring, breath-pause retention, and repetition handling.
  - *Discovery mode*: IDF-weighted inverted index over all 6,236 ayahs; matches rare single-word openers (e.g. `والفجر`, `والضحى`) while rejecting solitary common words (`الله`, `من`, `في`).
- Pre-allocated TypedArrays keep matching under 1 ms with minimal GC pressure.

### Offline Editions & Preferences (`lib/editions.ts`, `lib/state.ts`)
- Curated catalog of 8 translations, 3 transliterations (`en`, `tr`, `ru`), and 3 concise Tafsirs (`ar.muyassar`, `ar.jalalayn`, `id.jalalayn`).
- `validateAndFlattenEdition()` verifies HTTP 200, 114 Surahs, canonical ayah counts, and exact 6,236-ayah length before caching in IndexedDB (`idb-keyval`, `edition:<id>`).
- `loadActiveEditions()` reads exclusively from IndexedDB, so UI startup makes zero network calls.
- User preferences (active layers, theme, font size, density, UI language, custom `layerOrder`) live in `local:userEditionPreferences` via `wxt/storage`.

### Side Panel & i18n (`entrypoints/sidepanel/`, `lib/i18n.ts`)
- **Full Surah feed**: Renders the active Surah with scroll-anchored in-place body updates, **Follow Reciter** resume pill, Sajdah badges, copy button, and Prev/Next Surah navigation.
- **Surah picker**: Keyboard-navigable dialog with Arabic/English/number search, Eastern Arabic numeral support (`١٨:١٠`), Meccan/Medinan filters, and direct Ayah jump.
- **Settings**: Theme (System/Light/Dark/Sepia), English/Arabic runtime language switcher, text size, Comfortable/Compact density, pointer drag-to-reorder **Verse Card Order** (with keyboard `↑`/`↓` fallbacks), and categorized edition manager (`All`, `Translations`, `Tafsir`, `Transliteration`).
- **Runtime i18n (`lib/i18n.ts`)**: Loads `en` and `ar` bundles, handles Arabic *Tamyīz al-'Adad* verse pluralization, isolates mixed-direction tokens with `<bdi>` + CSS logical properties, and applies locale switches in a single synchronous frame (`.no-transitions`).

## 3. Permissions

| Permission | Purpose |
|---|---|
| `tabCapture` | Capture audio from the active tab during a listening session. |
| `activeTab` | Access the currently active tab when the user invokes the extension. |
| `offscreen` | Run Web Audio loopback and Blink SpeechRecognition outside the MV3 service worker. |
| `sidePanel` | Display the reader interface alongside the active tab. |
| `storage` | Persist session state and user reading preferences. |
| `https://api.alquran.cloud/*` | Download user-requested translation, transliteration, and Tafsir packs. |
