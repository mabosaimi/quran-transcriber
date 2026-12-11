# Quran Transcriber

A Chrome extension (Manifest V3) that listens to Quran recitation playing in any browser tab and follows along verse by verse in a side panel, with translations, transliteration, and concise Tafsir.

![Quran Transcriber live recitation tracking demo](docs/demo.gif)

*Recitation in demo: [Surah Ad-Duha (Mishary Rashid Alafasy)](https://www.youtube.com/watch?v=U22bA-lsCX0)*

## Features

- **Live recitation tracking**: Captures audio from your active tab (YouTube, Quran.com, etc.) and highlights the recited verse in real time without muting playback.
- **Full Surah reader**: Browse all 114 Surahs with search, Meccan/Medinan filters, direct Ayah jump (`18:10`, `البقرة ٢٥٥`), Prev/Next Surah navigation, and a **Follow Reciter** button when you scroll away.
- **Translations, Transliteration & Tafsir**: Download packs once (~1.2 MB each) for offline reading:
  - **8 Translations**: English (Saheeh International), Français, اردو, Bahasa Indonesia, Türkçe, Deutsch, Español, Русский
  - **3 Transliterations**: English, Türkçe, Русский (auto-paired with your translation language)
  - **3 Concise Tafsirs**: تفسير الميسر, تفسير الجلالين, Bahasa Indonesia Jalalayn, plus direct links to Quran.com
- **Customizable reading view**: System, Light, Dark, and Sepia themes, English & Arabic UI (instant RTL/LTR), text size scaling, Comfortable/Compact spacing, and drag-and-drop **Verse Card Order**.
- **Authentic Mushaf typography**: Bundled KFGQPC Uthmanic Script HAFS font (`UthmanicHafs1Ver18.woff2`) with Mushaf ayah medallions, Sajdah badges (`۩`), and one-click verse copy.

## Data & Network Usage

- This extension has no backend server, no accounts, and no analytics.
- Speech-to-text uses Chrome's built-in `SpeechRecognition` API (which in Chrome sends audio to Google's speech service during an active listening session). The extension itself does not record or store audio.
- Verse matching runs locally against the bundled Quran corpus. External requests only happen when you download an optional text pack from `api.alquran.cloud`.

## Install

### From GitHub Releases
1. Download the latest `quran-transcriber-*-chrome.zip` from [Releases](../../releases) and unzip it.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

### From Source
Requires Node.js 20+ and `pnpm`:

```bash
pnpm install
pnpm build
```

Then load `.output/chrome-mv3` via **Load unpacked** in `chrome://extensions`.

## Usage

1. Play a Quran recitation in any Chrome tab.
2. Click the extension icon in the toolbar (or press `Alt+Shift+L`) to open the side panel.
3. Click **Start Listening**.

## Development & Contributing

```bash
pnpm dev        # Start WXT dev mode
pnpm check      # Lint & format check (Biome)
pnpm typecheck  # TypeScript check
pnpm test       # Unit tests (Vitest)
pnpm build      # Production build (.output/chrome-mv3)
pnpm zip        # Package Chrome .zip (.output/)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to get started, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works under the hood, and [AGENTS.md](AGENTS.md) for project invariants.

## Credits & License

- **[Tanzil Project](https://tanzil.net/)**: Quran text corpus & Surah metadata
- **[Al-Quran Cloud](https://alquran.cloud/)**: Translation, transliteration, and Tafsir editions
- **[King Fahd Glorious Quran Printing Complex](https://qurancomplex.gov.sa/)**: Uthmanic Script HAFS font (`UthmanicHafs1Ver18`)

Licensed under the [MIT License](LICENSE).
