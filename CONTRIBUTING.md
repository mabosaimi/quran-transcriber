# Contributing

Contributions are welcome, from bug fixes and matcher improvements to new translations, Tafsirs, and UI languages.

## Local Setup

Requires Node.js 20+ and `pnpm` (do not use `npm` or `yarn`):

```bash
pnpm install
pnpm dev
```

Load `.output/chrome-mv3` via **Load unpacked** in `chrome://extensions` (with Developer mode enabled).

## Common Contributions

### Adding a translation, transliteration, or Tafsir
1. Find the edition identifier on [Al-Quran Cloud](https://alquran.cloud/api).
2. Add the edition metadata to `CURATED_EDITIONS` in `lib/editions.ts` (and `LANGUAGE_ENDONYMS` if it is a new language code).
3. Run `pnpm test` to verify directionality and uniqueness invariants.

### Adding or improving a UI language
1. Copy `public/_locales/en/messages.json` to `public/_locales/<locale>/messages.json` and translate the `message` values.
2. Register the locale in `lib/i18n.ts`, `lib/state.ts`, and the language selector in `entrypoints/sidepanel/index.html`.

### Code changes
- Read [AGENTS.md](AGENTS.md) first for extension invariants (Manifest V3 CSP, tab capture track routing, Web Audio loopback, and BiDi isolation).
- Keep pull requests focused on one change.
- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `ci:`).

## Before Opening a PR

All checks must pass locally:

```bash
pnpm check      # Biome lint & format check (use `pnpm format` to auto-format)
pnpm typecheck  # TypeScript strict check
pnpm test       # Vitest unit tests
pnpm build      # Production build
```
