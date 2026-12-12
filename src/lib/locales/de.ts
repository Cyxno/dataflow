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

  'editor.redoTitle': 'Wiederholen (Ctrl+Shift+Z)',
  'editor.redoAria': 'Wiederholen',
  'editor.toastRedone': 'Wiederholt.',
  'dnd.dropHint': 'Dateien hier ablegen, um sie als neue Tabellenblätter hinzuzufügen',
  'dnd.invalidFiles': { one: '{count} Datei wurde ignoriert — nur CSV- und Excel (.xlsx)-Dateien können abgelegt werden.', other: '{count} Dateien wurden ignoriert — nur CSV- und Excel (.xlsx)-Dateien können abgelegt werden.' },
  'dnd.xlsxOneAtATime': { one: '1 Excel-Datei wurde nicht importiert — lege Excel-Dateien einzeln ab.', other: '{count} Excel-Dateien wurden nicht importiert — lege Excel-Dateien einzeln ab.' },
  'dnd.mixedNote': 'Excel-Dateien aus einem gemischten Drop werden nicht importiert — lege sie einzeln ab (CSV-Dateien wurden im Kombinieren-Assistenten geöffnet).',
  'shortcuts.title': 'Tastaturkürzel',
  'shortcuts.undo': 'Rückgängig',
  'shortcuts.redo': 'Wiederholen',
  'shortcuts.find': 'Daten suchen',
  'shortcuts.export': 'Exportdialog öffnen',
  'shortcuts.close': 'Dialog oder Bereich schließen',
  'shortcuts.help': 'Diese Übersicht',
  'shortcuts.openAria': 'Tastaturkürzel anzeigen',
  'shortcuts.note': 'Kürzel funktionieren außerhalb von Textfeldern. Ctrl unter Windows/Linux, Cmd (⌘) unter macOS.',

  'save.saved': 'Gespeichert',
  'save.savedAt': 'Gespeichert {time}',
  'save.dirty': 'Nicht gespeicherte Änderungen',
  'save.saving': 'Speichern…',
  'save.failed': 'Speichern fehlgeschlagen — erneut',
  'save.sessionOnly': 'Nur diese Sitzung (große Datei)',

  'contextmenu.clear': 'Spalteninhalt leeren',
  'contextmenu.type': 'Datentyp',
  'contextmenu.freezeSoon': 'kommt in Phase G',
  'contextmenu.clearConfirmTitle': 'Spalteninhalt leeren',
  'contextmenu.clearConfirmMsg': 'Alle Werte in „{label}“ werden geleert. Die Spalte selbst bleibt bestehen. Du kannst dies danach rückgängig machen.',
  'contextmenu.clearConfirmBtn': 'Spalte leeren',
  'editor.toastColumnCleared': 'Spalte „{label}“ geleert.',

  'contextmenu.freeze': 'Spalte fixieren',
  'contextmenu.buttonAria': 'Spaltenmenü für {label}',

  'contextmenu.freezeThrough': 'Bis einschließlich dieser Spalte fixieren',
  'contextmenu.unfreeze': 'Spalten lösen',
};
