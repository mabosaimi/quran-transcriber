import { describe, expect, it } from 'vitest';
import {
  formatAyahMarker,
  formatUthmaniForDisplay,
  getSurahMeta,
  isMedinan,
  isSajdah,
  MEDINAN_SURAHS,
  SAJDAH_AYAHS,
  SURAHS,
  toArabicNumerals,
} from '@/lib/quran-meta';

describe('quran-meta', () => {
  describe('getSurahMeta & SURAHS', () => {
    it('contains 114 sequentially indexed Surahs with valid metadata and bounds checks', () => {
      expect(SURAHS).toHaveLength(114);
      expect(getSurahMeta(1)).toEqual({
        number: 1,
        nameArabic: 'الفاتحة',
        nameEnglish: 'Al-Fatihah',
        totalAyahs: 7,
        revelation: 'meccan',
      });
      expect(getSurahMeta(2)?.revelation).toBe('medinan');
      expect(getSurahMeta(114)).toEqual({
        number: 114,
        nameArabic: 'الناس',
        nameEnglish: 'An-Nas',
        totalAyahs: 6,
        revelation: 'meccan',
      });
      expect(getSurahMeta(0)).toBeUndefined();
      expect(getSurahMeta(115)).toBeUndefined();
      expect(getSurahMeta(-1)).toBeUndefined();
    });
  });

  describe('toArabicNumerals', () => {
    it('converts single and multi-digit integers to Eastern Arabic numerals', () => {
      expect(toArabicNumerals(0)).toBe('٠');
      expect(toArabicNumerals(7)).toBe('٧');
      expect(toArabicNumerals(42)).toBe('٤٢');
      expect(toArabicNumerals(286)).toBe('٢٨٦');
    });
  });

  describe('formatAyahMarker', () => {
    it('formats Arabic-Indic numerals for native KFGQPC Mushaf rosette rendering', () => {
      expect(formatAyahMarker(1)).toBe('١');
      expect(formatAyahMarker(22)).toBe('٢٢');
      expect(formatAyahMarker(286)).toBe('٢٨٦');
    });
  });

  describe('formatUthmaniForDisplay', () => {
    it('maps standard-Unicode Quranic marks to KFGQPC HAFS display codepoints without corrupting tanween', () => {
      // Standard Sukun (U+0652) -> Quranic dotless khah (U+06E1); Rounded Zero (U+06DF) -> U+0652
      expect(formatUthmaniForDisplay('تَجْعَلُوا۟')).toBe('تَجۡعَلُواْ');
      // 12:11 Ishmam (U+06EB) -> U+06EC
      expect(formatUthmaniForDisplay('تَأْمَ۫نَّا')).toBe('تَأۡمَ۬نَّا');
      // 52:37 Small Low Seen (U+06E3) -> U+06DC
      expect(formatUthmaniForDisplay('ٱلْمُصَۣيْطِرُونَ')).toBe('ٱلۡمُصَۜيۡطِرُونَ');
      // Preserves Alef Wasla (U+0671) and standard tanween intact
      expect(formatUthmaniForDisplay('ٱلَّذِى فِرَٰشًا')).toBe('ٱلَّذِى فِرَٰشًا');
    });
  });

  describe('isSajdah & SAJDAH_AYAHS', () => {
    it('identifies the 15 canonical Sajdah verses accurately', () => {
      expect(SAJDAH_AYAHS.size).toBe(15);
      expect(isSajdah(7, 206)).toBe(true);
      expect(isSajdah(22, 18)).toBe(true);
      expect(isSajdah(22, 77)).toBe(true);
      expect(isSajdah(32, 15)).toBe(true);
      expect(isSajdah(96, 19)).toBe(true);
      expect(isSajdah(1, 1)).toBe(false);
      expect(isSajdah(2, 255)).toBe(false);
    });
  });

  describe('revelation classification', () => {
    it('classifies exactly 28 Medinan and 86 Meccan Surahs', () => {
      expect(MEDINAN_SURAHS.size).toBe(28);
      const medinanCount = SURAHS.filter((s) => s.revelation === 'medinan').length;
      const meccanCount = SURAHS.filter((s) => s.revelation === 'meccan').length;
      expect(medinanCount).toBe(28);
      expect(meccanCount).toBe(86);
      expect(isMedinan(1)).toBe(false);
      expect(isMedinan(2)).toBe(true);
      expect(isMedinan(110)).toBe(true);
      expect(isMedinan(114)).toBe(false);
    });
  });
});
