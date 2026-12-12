import type { TranslationDict } from './en.js';

/**
 * Deutsch — Phase A: chrome + Sprache-Einstellungen only.
 * Missing keys fall back to English (see translate()).
 */
export const de: Partial<TranslationDict> = {
  'app.tagline': 'Von Rohdaten zu fertigen Tabellen',
  'app.filesStay': 'Deine Dateien bleiben auf deinem Gerät',
  'app.home': 'SheetSlicer Start',
  'app.themeDark': 'Zum dunklen Modus wechseln',
  'app.themeLight': 'Zum hellen Modus wechseln',
  'app.darkMode': 'Dunkler Modus',
  'app.lightMode': 'Heller Modus',
  'app.language': 'Sprache',

  'common.cancel': 'Abbrechen',
  'common.close': 'Schließen',
  'common.back': 'Zurück',
  'common.apply': 'Anwenden',
  'common.delete': 'Löschen',
  'common.save': 'Speichern',
  'common.remove': 'Entfernen',
  'common.loading': 'Laden…',

  'dialog.confirm': 'Bestätigen',
};
