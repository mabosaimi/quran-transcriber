# Chrome Web Store Listing & Compliance

Metadata, store copy, permission justifications, and privacy disclosures for **Quran Transcriber**.

## 1. Listing Metadata

| Field | Value | Limit |
|---|---|---|
| **Name** | Quran Transcriber | Max 45 chars |
| **Short Description** | Follow along with Quran recitations in real time via tab audio recognition, with translations, transliteration, and Tafsir. | 123 / 132 chars |
| **Primary Category** | Productivity | n/a |
| **Secondary Category** | Accessibility | n/a |
| **Languages** | English (`en`), Arabic (`ar`) | n/a |

## 2. Store Description

```text
Follow along with Quran recitations playing in any Chrome tab (YouTube, Quran.com, or streaming audio) right in your browser side panel.

KEY FEATURES:
• Live Recitation Tracking: Listens to your active tab and highlights each recited verse in real time with smooth auto-scrolling, while keeping tab audio audible.
• Full Surah Reader: Browse all 114 Surahs with search, Meccan/Medinan filters, direct Ayah jump (e.g. 18:10), and a Follow Reciter button whenever you scroll away.
• Translations, Transliteration & Tafsir:
  - 8 translations: English (Saheeh International), Français, اردو, Bahasa Indonesia, Türkçe, Deutsch, Español, Русский
  - 3 transliterations: English, Türkçe, Русский (auto-paired with your translation language)
  - 3 concise Tafsirs: Al-Muyassar, Al-Jalalayn, and Indonesian Jalalayn, plus links to Quran.com
• Customizable Reading View: System, Light, Dark, and Sepia themes; English and Arabic UI; adjustable text sizes; Comfortable/Compact spacing; and drag-and-drop Verse Card Order.
• Offline Packs & Authentic Script: Bundled Uthmani font with ayah markers and Sajdah badges. Download language packs once (~1.2 MB) and read offline anytime.

DATA & PRIVACY:
No accounts, analytics, or extension backend servers. Speech-to-text uses Chrome's built-in SpeechRecognition API while listening, verse matching runs locally in your browser, and audio is never recorded or stored.
```

## 3. Single-Purpose Statement

Real-time identification and synchronized display of Quranic verses, translations, transliteration, and concise Tafsir from browser tab recitation audio.

## 4. Permission Justifications

| Permission | Justification |
|---|---|
| `tabCapture` | Captures audio from the active tab via `tabCapture.getMediaStreamId()` only after the user clicks "Start Listening". |
| `activeTab` | Grants temporary access to the active tab when invoked via the toolbar icon or `Alt+Shift+L` shortcut. |
| `offscreen` | Runs Web Audio loopback and Chrome speech recognition in an offscreen document (`USER_MEDIA`), since MV3 service workers cannot access audio APIs. |
| `sidePanel` | Displays the synchronized Quran reader alongside the active browser tab. |
| `storage` | Stores reading preferences (theme, language, card order, active editions) and session listening state. |
| `https://api.alquran.cloud/*` | Fetches public Quran translation, transliteration, and Tafsir text packs only when requested by the user. |

## 5. Privacy Disclosure

- **Audio**: Passed directly to Chrome's built-in `SpeechRecognition` API while a listening session is active (in Chrome, this uses Google's speech recognition service). The extension does not record, store, or transmit audio to any developer-operated server.
- **Personal Data**: None collected. Zero analytics, cookies, accounts, or browsing history access.
- **Network Requests**: Extension-initiated requests are limited to downloading optional text packs from `https://api.alquran.cloud/` on user action. Once cached in IndexedDB, reading and verse matching run locally.
