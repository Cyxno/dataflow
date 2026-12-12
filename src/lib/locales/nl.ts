import type { TranslationDict } from './en.js';

/** Dutch — full coverage (enforced by TranslationDict). */
export const nl: TranslationDict = {
  'app.tagline': 'Van ruwe data naar strakke spreadsheets',
  'app.filesStay': 'Je bestanden blijven op je apparaat',
  'app.home': 'SheetSlicer home',
  'app.themeDark': 'Naar donkere modus',
  'app.themeLight': 'Naar lichte modus',
  'app.darkMode': 'Donkere modus',
  'app.lightMode': 'Lichte modus',
  'app.language': 'Taal',

  'common.cancel': 'Annuleren',
  'common.close': 'Sluiten',
  'common.back': 'Terug',
  'common.apply': 'Toepassen',
  'common.delete': 'Verwijderen',
  'common.save': 'Opslaan',
  'common.remove': 'Verwijderen',
  'common.loading': 'Laden…',

  'home.heroTitle': 'Van ruwe data naar strakke spreadsheets',
  'home.heroSub':
    'Sleep een rommelig CSV-bestand naar binnen. SheetSlicer maakt het schoon, laat je sorteren, filteren en kolommen ordenen — en exporteert daarna een professioneel Excel-bestand. Geen formules, geen menu’s, geen account.',
  'home.dropTitle': 'Sleep je CSV- of Excel-bestand hierheen',
  'home.dropActive': 'Laat het bestand los om te openen',
  'home.or': 'of',
  'home.chooseFile': 'Bestand kiezen',
  'home.supportedFormats': 'Ondersteunt CSV-bestanden met komma-, puntkomma- en tabscheiding, en Excel (.xlsx)-werkboeken',
  'home.dropAria': 'Een CSV-bestand uploaden',
  'home.trySample': 'Probeer de voorbeelddata',
  'home.combineFiles': 'CSV-bestanden combineren',
  'home.privacy': 'Je bestanden blijven op je apparaat',
  'home.step1Title': '1. Open je CSV',
  'home.step1Text': 'Wij herkennen het scheidingsteken en de kolomtypen voor je — datums, getallen en valuta inbegrepen.',
  'home.step2Title': '2. Maak het netjes',
  'home.step2Text': 'Verwijder duplicaten en lege rijen, hernoem kolommen, filter en sorteer met gewone taal.',
  'home.step3Title': '3. Exporteer naar Excel',
  'home.step3Text': 'Download een professioneel opgemaakt .xlsx met gestileerde koppen, filters en correcte getalformaten.',
  'home.recent': 'Onlangs geopend',
  'home.recentNote': 'Recente bestanden worden alleen in deze browser opgeslagen, op dit apparaat.',
  'home.removeRecent': 'Van dit apparaat verwijderen',
  'home.rows': { one: '{count} rij', other: '{count} rijen' },
  'home.columns': { one: '{count} kolom', other: '{count} kolommen' },
  'home.sheets': { one: '{count} blad', other: '{count} bladen' },
  'home.justNow': 'zojuist',
  'home.minutesAgo': { one: '{count} min geleden', other: '{count} min geleden' },
  'home.hoursAgo': { one: '{count} uur geleden', other: '{count} uur geleden' },
  'home.yesterday': 'gisteren',
  'home.daysAgo': { one: '{count} dag geleden', other: '{count} dagen geleden' },

  'dialog.confirm': 'Bevestigen',

  'app.toastLargeNotPersisted':
    'Dit bestand is groot en wordt daarom niet bewaard in “Onlangs geopend” nadat je het sluit. Exporteer het om een kopie te bewaren.',
  'app.toastOldXls':
    'Dat is het oude .xls Excel-formaat, dat SheetSlicer niet kan openen. Kies in Excel “Opslaan als” → Excel-werkmap (.xlsx) en probeer het opnieuw.',
  'app.toastNotCsvXlsx': '“{name}” is geen CSV- of Excel-bestand. Kies een .csv- of .xlsx-bestand.',
  'app.toastTooBig':
    'Dat bestand is groter dan 100 MB. SheetSlicer is gemaakt voor alledaagse spreadsheets — splits het bestand eerst.',
  'app.toastUnreadable': 'Dit bestand kon niet worden gelezen. Het kan beschadigd zijn of een niet-ondersteunde codering hebben.',
  'app.toastOpened': {
    one: '{name} geopend — {count} rij klaar om netjes te maken.',
    other: '{name} geopend — {count} rijen klaar om netjes te maken.',
  },
  'app.toastAddedSheet': {
    one: 'Blad toegevoegd — {count} rij klaar om netjes te maken.',
    other: 'Blad toegevoegd — {count} rijen klaar om netjes te maken.',
  },
  'app.toastAddedWorksheets': {
    one: '{count} werkblad toegevoegd aan {name}.{failed}',
    other: '{count} werkbladen toegevoegd aan {name}.{failed}',
  },
  'app.toastOpenedWorkbook': {
    one: '{name} geopend — {count} werkblad.',
    other: '{name} geopend — {count} werkbladen.',
  },
  'app.toastFailedSheets': {
    one: ' ({count} werkblad kon niet worden gelezen en is overgeslagen.)',
    other: ' ({count} werkbladen konden niet worden gelezen en zijn overgeslagen.)',
  },
  'app.toastSampleLoaded': 'Voorbeelddata geladen — probeer te sorteren op Prijs of de dubbele rij te verwijderen.',
  'app.toastUnavailable': 'Dat bestand is niet meer beschikbaar op dit apparaat.',
  'app.toastRemovedRecent': 'Verwijderd uit onlangs geopend op dit apparaat.',
  'app.toastDeletedSheet': 'Werkblad “{name}” verwijderd.',
  'app.toastBlankAdded':
    'Leeg werkblad toegevoegd. Gebruik “+ Blad” → Van CSV/Excel om het te vullen, of open een bestand vanaf Home.',
  'app.toastSkippedFiles': {
    one: '{count} bestand overgeslagen — combineren werkt met CSV-bestanden.',
    other: '{count} bestanden overgeslagen — combineren werkt met CSV-bestanden.',
  },
  'app.toastFileSkipped': '“{name}” kon niet worden gelezen en is overgeslagen.',
  'app.toastCombinedAdded': {
    one: 'Gecombineerd blad toegevoegd — {count} rij.{extra}',
    other: 'Gecombineerd blad toegevoegd — {count} rijen.{extra}',
  },
  'app.toastCreated': {
    one: '{name} aangemaakt — {count} rij.{extra}',
    other: '{name} aangemaakt — {count} rijen.{extra}',
  },
  'app.toastDupRemoved': {
    one: ' {count} dubbele rij verwijderd.',
    other: ' {count} dubbele rijen verwijderd.',
  },
  'app.toastTypeWarnings': {
    one: ' {count} kolomtype-waarschuwing (waarden ongewijzigd bewaard).',
    other: ' {count} kolomtype-waarschuwingen (waarden ongewijzigd bewaard).',
  },
  'tabs.hint': 'Sleep tabs om te herordenen · dubbelklik om te hernoemen',
  'tabs.renameAria': 'Werkblad {name} hernoemen',
  'tabs.deleteAria': 'Werkblad {name} verwijderen',
  'tabs.sheetNameLabel': 'Werkbladnaam',
  'tabs.addSheet': 'Blad',
  'tabs.addBlank': 'Leeg blad',
  'tabs.addCsv': 'Van CSV-bestand…',
  'tabs.addExcel': 'Van Excel-bestand…',
  'tabs.combineCsv': 'CSV-bestanden combineren…',
  'tabs.worksheetLabel': 'Werkbladen',
  'tabs.title': 'Sleep om te herordenen · dubbelklik om te hernoemen',
};
