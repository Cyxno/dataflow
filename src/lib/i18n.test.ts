import { describe, expect, it } from 'vitest';
import {
  baseLanguage,
  hasTranslation,
  isSupportedLocale,
  resolveLocale,
  translate,
} from './i18n.js';
import { en, type TranslationKey } from './locales/en.js';
import { nl } from './locales/nl.js';
import './locales/register-for-tests.js';

describe('resolveLocale', () => {
  it('detects each supported browser language', () => {
    expect(resolveLocale(null, ['en-US'])).toBe('en');
    expect(resolveLocale(null, ['nl-NL'])).toBe('nl');
    expect(resolveLocale(null, ['de-DE'])).toBe('de');
    expect(resolveLocale(null, ['fr-FR'])).toBe('fr');
  });
  it('maps regional variants to their base language', () => {
    expect(baseLanguage('nl-BE')).toBe('nl');
    expect(baseLanguage('de-AT')).toBe('de');
    expect(baseLanguage('fr-CA')).toBe('fr');
    expect(resolveLocale(null, ['nl-BE', 'en'])).toBe('nl');
    expect(resolveLocale(null, ['de-AT'])).toBe('de');
    expect(resolveLocale(null, ['fr-CA'])).toBe('fr');
  });
  it('walks navigator.languages in preference order', () => {
    expect(resolveLocale(null, ['es-ES', 'de-DE', 'en'])).toBe('de');
    expect(resolveLocale(null, ['xx', 'fr'])).toBe('fr');
  });
  it('falls back to English for unknown languages', () => {
    expect(resolveLocale(null, ['ja-JP'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
    expect(resolveLocale(null, null)).toBe('en');
    expect(resolveLocale(undefined, undefined)).toBe('en');
  });
  it('manual override wins over browser detection', () => {
    expect(resolveLocale('nl', ['en-US'])).toBe('nl');
    expect(resolveLocale('de', ['fr-FR'])).toBe('de');
    expect(resolveLocale('fr-CA', ['en'])).toBe('fr');
  });
  it('ignores an unsupported stored value', () => {
    expect(resolveLocale('xx', ['de'])).toBe('de');
    expect(isSupportedLocale('nl-BE')).toBe(true);
    expect(isSupportedLocale('xx')).toBe(false);
  });
});

describe('dictionaries', () => {
  it('nl covers every English key; de/fr cover the chrome keys', () => {
    const enKeys = Object.keys(en) as TranslationKey[];
    for (const key of enKeys) {
      expect((nl as Record<string, unknown>)[key], `nl missing ${key}`).toBeDefined();
    }
    expect(hasTranslation('de', 'common.cancel')).toBe(true);
    expect(hasTranslation('fr', 'common.cancel')).toBe(true);
    expect(hasTranslation('de', 'home.heroTitle')).toBe(false); // falls back to en
  });

  it('translate interpolates params and picks plurals', () => {
    expect(translate('en', 'home.rows', { count: 1 })).toBe('1 row');
    expect(translate('en', 'home.rows', { count: 5 })).toBe('5 rows');
    expect(translate('nl', 'home.rows', { count: 1 })).toBe('1 rij');
    expect(translate('nl', 'home.rows', { count: 5 })).toBe('5 rijen');
  });

  it('falls back to English for untranslated de/fr keys', () => {
    expect(translate('de', 'home.heroTitle')).toBe(en['home.heroTitle']);
    expect(translate('fr', 'home.heroTitle')).toBe(en['home.heroTitle']);
    expect(translate('de', 'common.cancel')).toBe('Abbrechen');
  });
});
