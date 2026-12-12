/**
 * i18n core (pure — no Svelte runes, so Node tests can import it).
 * The reactive wrapper lives in `i18n.svelte.ts`; components import
 * `t()`/`getLocale()` from there. This module owns:
 *  - supported locales and browser-language detection
 *    (navigator.languages order, regional variants → base language,
 *    English fallback, manual override wins);
 *  - dictionary lookup with English fallback for missing keys
 *    (all four locales have full parity since 0.4.0 Fase 7; the
 *    fallback remains as a safety net, e.g. for future keys);
 *  - `{param}` interpolation and one/other plural selection.
 */
import { en, type TranslationKey, type TranslationValue } from './locales/en.js';

export type Locale = 'en' | 'nl' | 'de' | 'fr';

export const SUPPORTED_LOCALES: Locale[] = ['en', 'nl', 'de', 'fr'];

/** Base language of a BCP-47-ish tag: "nl-BE" → "nl", "fr" → "fr". */
export function baseLanguage(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  return base && base !== '' ? base : null;
}

export function isSupportedLocale(tag: string | null | undefined): tag is Locale {
  const base = baseLanguage(tag);
  return base !== null && (SUPPORTED_LOCALES as string[]).includes(base);
}

/**
 * Resolves the active locale:
 * 1. manual override (persisted choice) if supported;
 * 2. first supported entry of `navigator.languages` (in order,
 *    regional variants mapped to their base language);
 * 3. English.
 */
export function resolveLocale(
  stored: string | null | undefined,
  languages: readonly string[] | null | undefined,
): Locale {
  if (isSupportedLocale(stored)) return baseLanguage(stored) as Locale;
  if (languages) {
    for (const lang of languages) {
      if (isSupportedLocale(lang)) return baseLanguage(lang) as Locale;
    }
  }
  return 'en';
}

/** Display names for the language selector (endonyms). */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  nl: 'Nederlands',
  de: 'Deutsch',
  fr: 'Français',
};

/** Full BCP-47 tag used for Intl formatting per locale. */
export const LOCALE_TAGS: Record<Locale, string> = {
  en: 'en',
  nl: 'nl-NL',
  de: 'de-DE',
  fr: 'fr-FR',
};

type Dict = Partial<Record<TranslationKey, TranslationValue>>;

// Dictionaries are registered lazily by i18n.svelte.ts via registerDict
// to avoid a static import cycle (components ← i18n.svelte ← i18n ← locales).
const dicts = new Map<Locale, Dict>();
dicts.set('en', en);

export function registerDict(locale: Locale, dict: Dict): void {
  dicts.set(locale, dict);
}

export function hasTranslation(locale: Locale, key: TranslationKey): boolean {
  return dicts.get(locale)?.[key] !== undefined;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  );
}

/**
 * Translates `key` for `locale`, falling back to English for missing
 * translations (safety net — all locales have full parity). Plural objects select
 * `one` when `params.count === 1`, else `other`.
 */
export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const value: TranslationValue | undefined = dicts.get(locale)?.[key] ?? en[key];
  if (value === undefined) return key;
  const template =
    typeof value === 'string'
      ? value
      : params?.count === 1 || params?.count === '1'
        ? value.one
        : value.other;
  return interpolate(template, params);
}
