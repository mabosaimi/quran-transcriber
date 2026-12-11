import { beforeAll, describe, expect, it } from 'vitest';
import {
  getCorpusAyah,
  getSurahVerses,
  initCorpus,
  isCorpusLoaded,
  type QuranVerseTuple,
} from '@/lib/quran-corpus';
import { formatAyahMarker, formatUthmaniForDisplay, SURAHS } from '@/lib/quran-meta';
import rawQuranCorpus from '@/public/data/quran.json';
import hafsFontDataUrl from '@/public/fonts/UthmanicHafs1Ver18.woff2?inline';

function decodeDataUrlBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Expected base64 data URL for bundled font');
  }
  const binary = atob(dataUrl.slice(commaIdx + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

describe('Quran Corpus Accessor (lib/quran-corpus)', () => {
  beforeAll(() => {
    initCorpus(rawQuranCorpus as QuranVerseTuple[]);
  });

  it('loads all 6,236 verses across all 114 Surahs matching canonical counts', () => {
    expect(isCorpusLoaded()).toBe(true);
    let total = 0;
    for (let s = 1; s <= 114; s++) {
      const verses = getSurahVerses(s);
      expect(verses.length).toBe(SURAHS[s - 1]?.totalAyahs);
      total += verses.length;
    }
    expect(total).toBe(6236);
  });

  it('computes accurate corpus indices and metadata at Surah boundaries', () => {
    const fatihah = getSurahVerses(1);
    expect(fatihah[0]?.uthmani).toBe('بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ');
    expect(fatihah[6]?.index).toBe(6);

    const baqarah = getSurahVerses(2);
    expect(baqarah[0]?.index).toBe(7);
    expect(baqarah[254]?.ayah).toBe(255); // Ayat al-Kursi
    expect(baqarah[285]?.index).toBe(292);

    const nas = getSurahVerses(114);
    expect(nas[5]?.index).toBe(6235);
  });

  it('returns empty array for out-of-range Surah numbers', () => {
    expect(getSurahVerses(0)).toEqual([]);
    expect(getSurahVerses(115)).toEqual([]);
    expect(getSurahVerses(-1)).toEqual([]);
  });

  it('returns cached array reference on repeated Surah lookups', () => {
    expect(getSurahVerses(36)).toBe(getSurahVerses(36));
  });

  it('retrieves single ayahs by global corpus index and guards bounds', () => {
    expect(getCorpusAyah(0)).toMatchObject({ surah: 1, ayah: 1 });
    expect(getCorpusAyah(6235)).toMatchObject({ surah: 114, ayah: 6 });
    expect(getCorpusAyah(-1)).toBeUndefined();
    expect(getCorpusAyah(6236)).toBeUndefined();
  });

  it('flags Sajdah verses accurately in corpus records', () => {
    const surah32 = getSurahVerses(32);
    expect(surah32[14]?.isSajdah).toBe(true); // 32:15
    expect(surah32[13]?.isSajdah).toBe(false); // 32:14
  });

  it('bundles valid UthmanicHafs1Ver18.woff2 and leaves zero incompatible display codepoints across all 6,236 verses', () => {
    const bytes = decodeDataUrlBytes(hafsFontDataUrl);
    const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
    expect(magic).toBe('wOF2');

    // Codepoints that render broken glyphs in KFGQPC HAFS (06DF, 06EB, 06E3) or
    // KFGQPC-only tanween remappings (0656, 0657, 065E) that would corrupt copy/paste
    const disallowedInDisplay = new Set([0x06df, 0x06eb, 0x06e3, 0x0656, 0x0657, 0x065e]);
    const foundBad = new Set<string>();

    for (const [, , uthmani] of rawQuranCorpus as QuranVerseTuple[]) {
      const displayed = formatUthmaniForDisplay(uthmani);
      for (const ch of displayed) {
        const cp = ch.codePointAt(0) ?? 0;
        if (disallowedInDisplay.has(cp)) {
          foundBad.add(`U+${cp.toString(16).toUpperCase().padStart(4, '0')}`);
        }
      }
    }

    expect([...foundBad]).toEqual([]);
    expect(formatAyahMarker(22)).toBe('٢٢');
  });
});
