import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CURATED_EDITIONS,
  DEFAULT_TRANSLITERATION_ID,
  deleteCachedEdition,
  EditionNetworkError,
  EditionValidationError,
  fetchAndCacheEdition,
  formatEditionAuthors,
  getCachedEdition,
  getCachedEditionIds,
  getLanguageEndonym,
  loadActiveEditions,
  resolveEditionDirection,
  resolveTransliterationForLanguage,
  validateAndFlattenEdition,
} from '@/lib/editions';
import { SURAHS } from '@/lib/quran-meta';

function buildMockValidPayload(identifier = 'en.mock', direction = 'ltr') {
  const surahs = SURAHS.map((meta) => {
    const ayahs = Array.from({ length: meta.totalAyahs }, (_, i) => ({
      number: i + 1,
      text: `Translation of Surah ${meta.number} Ayah ${i + 1}`,
      numberInSurah: i + 1,
    }));
    return {
      number: meta.number,
      name: meta.nameArabic,
      ayahs,
    };
  });

  return {
    code: 200,
    status: 'OK',
    data: {
      edition: {
        identifier,
        name: 'Mock Edition',
        englishName: 'Mock Edition English',
        language: 'en',
        type: 'translation',
        direction,
      },
      surahs,
    },
  };
}

describe('lib/editions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('CURATED_EDITIONS & transliteration pairing', () => {
    it('maintains unique identifiers and valid directionality across all curated editions', () => {
      const ids = CURATED_EDITIONS.map((e) => e.identifier);
      expect(new Set(ids).size).toBe(ids.length);

      for (const edition of CURATED_EDITIONS) {
        expect(edition.nativeName.length).toBeGreaterThan(0);
        const expectedDir = edition.language === 'ar' || edition.language === 'ur' ? 'rtl' : 'ltr';
        expect(edition.direction).toBe(expectedDir);
      }
    });

    it('dynamically pairs transliterations by language with fallback to default', () => {
      expect(resolveTransliterationForLanguage('tr').identifier).toBe('tr.transliteration');
      expect(resolveTransliterationForLanguage('ru').identifier).toBe('ru.transliteration');
      expect(resolveTransliterationForLanguage('fr').identifier).toBe(DEFAULT_TRANSLITERATION_ID);
    });
  });

  describe('getLanguageEndonym', () => {
    it('returns native language names for supported codes', () => {
      expect(getLanguageEndonym('ar')).toBe('العربية');
      expect(getLanguageEndonym('fr')).toBe('Français');
      expect(getLanguageEndonym('ur')).toBe('اردو');
      expect(getLanguageEndonym('id')).toBe('Bahasa Indonesia');
      expect(getLanguageEndonym('ru')).toBe('Русский');
    });

    it('falls back to uppercase code for unknown languages', () => {
      expect(getLanguageEndonym('zh')).toBe('ZH');
    });
  });

  describe('formatEditionAuthors', () => {
    it('deduplicates identical names', () => {
      expect(formatEditionAuthors('Saheeh International', 'Saheeh International')).toBe(
        'Saheeh International',
      );
    });

    it('prefers the longer complete name when one contains the other', () => {
      expect(
        formatEditionAuthors('Bubenheim & Elyas', 'A. S. F. Bubenheim and N. Elyas'),
      ).toBe('A. S. F. Bubenheim and N. Elyas');
      expect(formatEditionAuthors('Cortes', 'Julio Cortes')).toBe('Julio Cortes');
      expect(formatEditionAuthors('Diyanet İşleri', 'Diyanet Isleri')).toBe('Diyanet İşleri');
    });

    it('combines distinct names across scripts with a separator', () => {
      expect(formatEditionAuthors('جالندہری', 'Fateh Muhammad Jalandhry')).toBe(
        'جالندہری · Fateh Muhammad Jalandhry',
      );
      expect(formatEditionAuthors('Кулиев', 'Elmir Kuliev')).toBe('Кулиев · Elmir Kuliev');
    });
  });

  describe('validateAndFlattenEdition', () => {
    it('successfully validates and flattens a valid 6,236-ayah payload', () => {
      const payload = buildMockValidPayload('en.test', 'ltr');
      const edition = validateAndFlattenEdition(payload);

      expect(edition.identifier).toBe('en.test');
      expect(edition.direction).toBe('ltr');
      expect(edition.type).toBe('translation');
      expect(edition.ayahs.length).toBe(6236);
      expect(edition.ayahs[0]).toBe('Translation of Surah 1 Ayah 1');
      expect(edition.ayahs[6235]).toBe('Translation of Surah 114 Ayah 6');
    });

    it('assigns direction rtl for Urdu when API payload omits direction', () => {
      const payload = buildMockValidPayload('ur.jalandhry');
      // @ts-expect-error test real-world API behavior where direction is omitted
      delete payload.data.edition.direction;
      payload.data.edition.language = 'ur';
      const edition = validateAndFlattenEdition(payload);

      expect(edition.identifier).toBe('ur.jalandhry');
      expect(edition.direction).toBe('rtl');
    });

    it('throws EditionValidationError when payload is null or not an object', () => {
      expect(() => validateAndFlattenEdition(null)).toThrow(EditionValidationError);
      expect(() => validateAndFlattenEdition('string')).toThrow(EditionValidationError);
    });

    it('throws EditionValidationError when status is not OK or code is not 200', () => {
      expect(() =>
        validateAndFlattenEdition({ code: 404, status: 'Not Found', data: {} }),
      ).toThrow(EditionValidationError);
    });

    it('throws EditionValidationError when surahs array length is not 114', () => {
      const payload = buildMockValidPayload();
      payload.data.surahs = payload.data.surahs.slice(0, 100);
      expect(() => validateAndFlattenEdition(payload)).toThrow(
        /Surah count mismatch: expected 114/,
      );
    });

    it('throws EditionValidationError when ayah count for a Surah is incorrect', () => {
      const payload = buildMockValidPayload();
      // Al-Fatihah (Surah 1) must have 7 ayahs; set it to 6
      payload.data.surahs[0]!.ayahs = payload.data.surahs[0]!.ayahs.slice(0, 6);
      expect(() => validateAndFlattenEdition(payload)).toThrow(
        /Surah 1 \(Al-Fatihah\) ayah count mismatch: expected 7, received 6/,
      );
    });

    it('throws EditionValidationError when an ayah text is missing or not a string', () => {
      const payload = buildMockValidPayload();
      // @ts-expect-error invalid test payload
      payload.data.surahs[0]!.ayahs[0] = { number: 1, text: null };
      expect(() => validateAndFlattenEdition(payload)).toThrow(
        /text is missing or not a string/,
      );
    });

    it('throws EditionValidationError when edition metadata is missing', () => {
      const payload = buildMockValidPayload();
      // @ts-expect-error invalid test payload
      payload.data.edition = null;
      expect(() => validateAndFlattenEdition(payload)).toThrow(
        /Missing or invalid edition metadata/,
      );
    });
  });

  describe('fetchAndCacheEdition', () => {
    it('returns cached edition if already stored', async () => {
      const validPayload = buildMockValidPayload('en.cached');
      const expected = validateAndFlattenEdition(validPayload);

      // Pre-cache
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      const { set } = await import('idb-keyval');
      await set('edition:en.cached', expected);

      const result = await fetchAndCacheEdition('en.cached');
      expect(result).toEqual(expected);
      expect(mockFetch).not.toHaveBeenCalled();

      await deleteCachedEdition('en.cached');
    });

    it('fetches, validates, and stores edition on cache miss', async () => {
      const validPayload = buildMockValidPayload('en.remote');
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => validPayload,
      });

      const result = await fetchAndCacheEdition('en.remote');
      expect(result.identifier).toBe('en.remote');
      expect(result.ayahs.length).toBe(6236);

      const inCache = await getCachedEdition('en.remote');
      expect(inCache).toBeDefined();
      expect(inCache?.identifier).toBe('en.remote');

      await deleteCachedEdition('en.remote');
    });

    it('automatically heals stale direction ltr to rtl for Urdu cached edition', async () => {
      const mock = validateAndFlattenEdition(buildMockValidPayload('ur.jalandhry'));
      const staleMock = { ...mock, direction: 'ltr' as const };
      const { set } = await import('idb-keyval');
      await set('edition:ur.jalandhry', staleMock);

      const cached = await getCachedEdition('ur.jalandhry');
      expect(cached?.direction).toBe('rtl');

      await deleteCachedEdition('ur.jalandhry');
    });

    it('coalesces concurrent downloads of the same edition into a single fetch', async () => {
      const validPayload = buildMockValidPayload('en.dedup');
      let resolveFetch!: (value: unknown) => void;
      const mockFetch = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const p1 = fetchAndCacheEdition('en.dedup');
      const p2 = fetchAndCacheEdition('en.dedup');

      // Allow both calls to pass the async IndexedDB cache check
      await vi.waitFor(() => {
        expect(mockFetch).toHaveBeenCalledTimes(1);
      });

      resolveFetch({
        ok: true,
        json: async () => validPayload,
      });

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(r1).toEqual(r2);
      expect(r1.identifier).toBe('en.dedup');

      await deleteCachedEdition('en.dedup');
    });

    it('clears in-flight state after a failed download so a retry succeeds', async () => {
      const validPayload = buildMockValidPayload('en.retry');
      const mockFetch = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => validPayload,
        });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.retry')).rejects.toThrow(EditionNetworkError);

      const retried = await fetchAndCacheEdition('en.retry');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(retried.identifier).toBe('en.retry');

      await deleteCachedEdition('en.retry');
    });

    it('times out a stalled fetch request and throws EditionNetworkError', async () => {
      const mockFetch = vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.timeout', undefined, 25)).rejects.toThrow(
        /Timed out fetching edition en\.timeout/,
      );
      expect(await getCachedEdition('en.timeout')).toBeUndefined();
    });

    it('times out a stalled response body read and throws EditionNetworkError', async () => {
      const mockFetch = vi.fn((_url: string, init?: RequestInit) => {
        return Promise.resolve({
          ok: true,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(new DOMException('The operation was aborted.', 'AbortError'));
              });
            }),
        });
      });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.body-timeout', undefined, 25)).rejects.toThrow(
        /Timed out reading edition en\.body-timeout/,
      );
      expect(await getCachedEdition('en.body-timeout')).toBeUndefined();
    });

    it('rejects immediately without fetching when caller passes an already-aborted signal', async () => {
      const controller = new AbortController();
      controller.abort();
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.aborted', controller.signal)).rejects.toThrow(
        EditionNetworkError,
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('throws EditionNetworkError on HTTP error or malformed JSON without caching', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      }) as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.http-err')).rejects.toThrow(/HTTP 503/);
      expect(await getCachedEdition('en.http-err')).toBeUndefined();

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token');
        },
      }) as unknown as typeof fetch;

      await expect(fetchAndCacheEdition('en.bad-json')).rejects.toThrow(/Malformed JSON/);
      expect(await getCachedEdition('en.bad-json')).toBeUndefined();
    });
  });

  describe('resolveEditionDirection', () => {
    it('returns rtl for curated Urdu edition and RTL language codes', () => {
      expect(resolveEditionDirection('ur.jalandhry')).toBe('rtl');
      expect(resolveEditionDirection(undefined, 'ur')).toBe('rtl');
      expect(resolveEditionDirection(undefined, 'ar')).toBe('rtl');
    });

    it('returns ltr for Latin script languages', () => {
      expect(resolveEditionDirection('en.sahih')).toBe('ltr');
      expect(resolveEditionDirection(undefined, 'en')).toBe('ltr');
      expect(resolveEditionDirection(undefined, 'fr')).toBe('ltr');
    });

    it('honors explicit direction parameter when specified', () => {
      expect(resolveEditionDirection('custom', 'en', 'rtl')).toBe('rtl');
      expect(resolveEditionDirection('custom', 'ur', 'ltr')).toBe('ltr');
    });
  });

  describe('getCachedEditionIds', () => {
    it('tracks cached edition identifiers across add and delete', async () => {
      const mock = validateAndFlattenEdition(buildMockValidPayload('en.id-test'));
      const { set } = await import('idb-keyval');
      await set('edition:en.id-test', mock);

      const ids = await getCachedEditionIds();
      expect(ids).toContain('en.id-test');

      await deleteCachedEdition('en.id-test');
      const afterIds = await getCachedEditionIds();
      expect(afterIds).not.toContain('en.id-test');
    });
  });

  describe('loadActiveEditions', () => {
    it('loads requested transliteration and translations into a map', async () => {
      const translitEdition = validateAndFlattenEdition(buildMockValidPayload('en.translit-test'));
      translitEdition.type = 'transliteration';
      const translationEdition = validateAndFlattenEdition(buildMockValidPayload('en.trans-test'));

      const { set } = await import('idb-keyval');
      await set('edition:en.translit-test', translitEdition);
      await set('edition:en.trans-test', translationEdition);

      const map = await loadActiveEditions({
        activeTranslationId: 'en.trans-test',
        showTransliteration: true,
        activeTransliterationId: 'en.translit-test',
        activeTranslationIds: ['en.trans-test'],
      });

      expect(map.size).toBe(2);
      expect(map.has('en.translit-test')).toBe(true);
      expect(map.has('en.trans-test')).toBe(true);

      await deleteCachedEdition('en.translit-test');
      await deleteCachedEdition('en.trans-test');
    });

    it('loads requested tafsir into active editions map when enabled', async () => {
      const tafsirEdition = validateAndFlattenEdition(buildMockValidPayload('ar.muyassar-test'));
      tafsirEdition.type = 'tafsir';

      const { set } = await import('idb-keyval');
      await set('edition:ar.muyassar-test', tafsirEdition);

      const map = await loadActiveEditions({
        activeTranslationId: null,
        showTransliteration: false,
        activeTransliterationId: 'en.transliteration',
        activeTranslationIds: [],
        showTafsir: true,
        activeTafsirId: 'ar.muyassar-test',
      });

      expect(map.size).toBe(1);
      expect(map.has('ar.muyassar-test')).toBe(true);
      expect(map.get('ar.muyassar-test')?.type).toBe('tafsir');

      await deleteCachedEdition('ar.muyassar-test');
    });

    it('loads nothing when Arabic Only is selected and transliteration is disabled', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      const map = await loadActiveEditions({
        activeTranslationId: null,
        showTransliteration: false,
        activeTransliterationId: 'en.transliteration',
        activeTranslationIds: [],
      });

      expect(map.size).toBe(0);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });
});
