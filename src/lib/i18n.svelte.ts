/**
 * Reactive i18n state for Svelte components.
 *
 * `t(key, params)` reads the current locale state, so components
 * re-render automatically when the user switches language.
 * The manual choice persists in localStorage (`sheetslicer-locale` — legacy key, kept for compatibility)
 * and always wins over browser detection (see `resolveLocale` in
 * the pure core, `i18n.ts`).
 */
import { translate, resolveLocale, LOCALE_TAGS, type Locale } from './i18n.js';
import type { TranslationKey } from './locales/en.js';
import { nl } from './locales/nl.js';
import { de } from './locales/de.js';
import { fr } from './locales/fr.js';
import { registerDict } from './i18n.js';

registerDict('nl', nl);
registerDict('de', de);
registerDict('fr', fr);

const STORAGE_KEY = 'sheetslicer-locale'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.

function initialLocale(): Locale {
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const languages =
      typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : null;
    const locale = resolveLocale(stored, languages);
    if (typeof document !== 'undefined') document.documentElement.lang = locale;
    return locale;
  } catch {
    return 'en';
  }
}

const localeState = $state<{ current: Locale }>({ current: initialLocale() });

export function getLocale(): Locale {
  return localeState.current;
}

export function getLocaleTag(): string {
  return LOCALE_TAGS[localeState.current];
}

export function setLocale(locale: Locale): void {
  localeState.current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* storage unavailable — choice applies for this session only */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

/** Translates with the active locale (reactive in components). */
export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return translate(localeState.current, key, params);
}

export type { Locale };
