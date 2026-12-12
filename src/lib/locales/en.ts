/**
 * English dictionary — the source of truth for translation keys.
 * `nl` must cover every key (enforced by `Record<TranslationKey, string>`),
 * `de`/`fr` may be partial (English fallback applies, see i18n.ts).
 * Values with `{name}` placeholders are interpolated by `t()`.
 * Pluralizable strings use `{ one, other }` with `{count}` available.
 */
export const en = {
  // App chrome
  'app.tagline': 'From raw data to polished spreadsheets',
  'app.filesStay': 'Your files stay on your device',
  'app.home': 'SheetSlicer home',
  'app.themeDark': 'Switch to dark theme',
  'app.themeLight': 'Switch to light theme',
  'app.darkMode': 'Dark mode',
  'app.lightMode': 'Light mode',
  'app.language': 'Language',

  // Common actions
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.back': 'Back',
  'common.apply': 'Apply',
  'common.delete': 'Delete',
  'common.save': 'Save',
  'common.remove': 'Remove',
  'common.loading': 'Loading…',

  // Home
  'home.heroTitle': 'From raw data to polished spreadsheets',
  'home.heroSub':
    'Drop in a messy CSV file. SheetSlicer cleans it up, lets you sort, filter and tidy the columns — then exports a professional Excel file. No formulas, no menus, no account.',
  'home.dropTitle': 'Drag & drop your CSV or Excel file here',
  'home.dropActive': 'Drop the file to open it',
  'home.or': 'or',
  'home.chooseFile': 'Choose a file',
  'home.supportedFormats': 'Supports comma, semicolon and tab separated CSV files, and Excel (.xlsx) workbooks',
  'home.dropAria': 'Upload a CSV file',
  'home.trySample': 'Try the sample data',
  'home.combineFiles': 'Combine CSV files',
  'home.privacy': 'Your files stay on your device',
  'home.step1Title': '1. Open your CSV',
  'home.step1Text': 'We detect the separator and column types for you — dates, numbers and currency included.',
  'home.step2Title': '2. Tidy it up',
  'home.step2Text': 'Remove duplicates and empty rows, rename columns, filter and sort with plain-language controls.',
  'home.step3Title': '3. Export to Excel',
  'home.step3Text': 'Download a professionally formatted .xlsx with styled headers, filters and correct number formats.',
  'home.recent': 'Recently opened',
  'home.recentNote': 'Recent files are stored only in this browser, on this device.',
  'home.removeRecent': 'Remove from this device',
  'home.removeAria': 'Remove {name} from recent projects',
  'home.rows': { one: '{count} row', other: '{count} rows' },
  'home.columns': { one: '{count} column', other: '{count} columns' },
  'home.sheets': { one: '{count} sheet', other: '{count} sheets' },
  'home.justNow': 'just now',
  'home.minutesAgo': { one: '{count} min ago', other: '{count} min ago' },
  'home.hoursAgo': { one: '{count} h ago', other: '{count} h ago' },
  'home.yesterday': 'yesterday',
  'home.daysAgo': { one: '{count} day ago', other: '{count} days ago' },

  // Dialog (generic confirm)
  'dialog.confirm': 'Confirm',

  // App toasts
  'app.toastLargeNotPersisted':
    'This file is large, so it will not be kept in “Recently opened” after you close it. Export it to keep a copy.',
  'app.toastOldXls':
    'That is the old .xls Excel format, which SheetSlicer cannot open. In Excel, choose “Save as” → Excel Workbook (.xlsx), then try again.',
  'app.toastNotCsvXlsx': '“{name}” is not a CSV or Excel file. Please choose a .csv or .xlsx file.',
  'app.toastTooBig':
    'That file is larger than 100 MB. SheetSlicer is built for everyday spreadsheets — try splitting the file first.',
  'app.toastUnreadable': 'This file could not be read. It may be corrupted or in an unsupported encoding.',
  'app.toastOpened': {
    one: 'Opened {name} — {count} row ready to tidy.',
    other: 'Opened {name} — {count} rows ready to tidy.',
  },
  'app.toastAddedSheet': {
    one: 'Added sheet — {count} row ready to tidy.',
    other: 'Added sheet — {count} rows ready to tidy.',
  },
  'app.toastAddedWorksheets': {
    one: 'Added {count} worksheet to {name}.{failed}',
    other: 'Added {count} worksheets to {name}.{failed}',
  },
  'app.toastOpenedWorkbook': {
    one: 'Opened {name} — {count} worksheet.',
    other: 'Opened {name} — {count} worksheets.',
  },
  'app.toastFailedSheets': {
    one: ' ({count} worksheet could not be read and was skipped.)',
    other: ' ({count} worksheets could not be read and were skipped.)',
  },
  'app.toastSampleLoaded': 'Sample data loaded — try sorting by Price or removing the duplicate row.',
  'app.toastUnavailable': 'That file is no longer available on this device.',
  'app.toastRemovedRecent': 'Removed from recently opened on this device.',
  'app.toastDeletedSheet': 'Deleted worksheet “{name}”.',
  'app.toastBlankAdded':
    'Blank worksheet added. Use “+ Sheet” → From CSV/Excel to fill it, or open a file from Home.',
  'app.toastSkippedFiles': {
    one: '{count} file skipped — combining works with CSV files.',
    other: '{count} files skipped — combining works with CSV files.',
  },
  'app.toastFileSkipped': '“{name}” could not be read and was skipped.',
  'app.toastCombinedAdded': {
    one: 'Combined sheet added — {count} row.{extra}',
    other: 'Combined sheet added — {count} rows.{extra}',
  },
  'app.toastCreated': {
    one: 'Created {name} — {count} row.{extra}',
    other: 'Created {name} — {count} rows.{extra}',
  },
  'app.toastDupRemoved': {
    one: ' Removed {count} duplicate row.',
    other: ' Removed {count} duplicate rows.',
  },
  'app.toastTypeWarnings': {
    one: ' {count} column type warning (values kept as-is).',
    other: ' {count} column type warnings (values kept as-is).',
  },
  // Sheet tabs
  'tabs.hint': 'Drag tabs to reorder · double-click to rename',
  'tabs.renameAria': 'Rename worksheet {name}',
  'tabs.deleteAria': 'Delete worksheet {name}',
  'tabs.sheetNameLabel': 'Worksheet name',
  'tabs.addSheet': 'Sheet',
  'tabs.addBlank': 'Blank sheet',
  'tabs.addCsv': 'From CSV file…',
  'tabs.addExcel': 'From Excel file…',
  'tabs.combineCsv': 'Combine CSV files…',
  'tabs.worksheetLabel': 'Worksheets',
  'tabs.title': 'Drag to reorder · double-click to rename',

  // Import preview + CSV parser messages
  'preview.chooseDifferent': 'Choose a different file',
  'preview.checkFile': 'Check your file',
  'preview.detected': '{name} — {rows} rows, {cols} columns detected. Adjust anything below before opening.',
  'preview.detectedRest': '— {rows} rows, {cols} columns detected. Adjust anything below before opening.',
  'preview.unreadable': 'This file could not be read',
  'preview.separator': 'Column separator',
  'preview.hasHeader': 'First row contains column names',
  'preview.columnN': 'Column {n}',
  'preview.showingFirst': 'Showing first {shown} of {total} rows',
  'preview.openInEditor': 'Open in editor',
  'csv.emptyFile': 'This file appears to be empty. Choose a CSV file with at least one row of data.',
  'csv.raggedLine': 'Line {line} has a different number of columns than the first line. It will be padded or trimmed so nothing shifts.',
  'csv.lineProblem': 'Line {line}: {message}',
  'csv.oneColumn': 'Only one column was found. If your file uses a different separator (such as “;”), pick it above.',

  // XLSX preview
  'xlsx.checkExcel': 'Check your Excel file',
  'xlsx.sheetsFound': { one: '— {count} worksheet found.', other: '— {count} worksheets found.' },
  'xlsx.importMode': 'Import mode',
  'xlsx.importAll': 'Import all worksheets',
  'xlsx.importSingle': 'Import only one worksheet',
  'xlsx.worksheetUnreadable': 'This worksheet could not be read',
  'xlsx.workbookUnreadable': 'This workbook could not be read',
  'xlsx.formulaNote': {
    one: 'This worksheet contains {count} formula cell. SheetSlicer imports the last calculated values — formulas themselves are not kept.',
    other: 'This worksheet contains {count} formula cells. SheetSlicer imports the last calculated values — formulas themselves are not kept.',
  },
  'xlsx.formulaNoValue': '{count} of them had no calculated value and will be empty.',
  'xlsx.errorCells': {
    one: '{count} error cell (such as #DIV/0!) will be imported as empty.',
    other: '{count} error cells (such as #DIV/0!) will be imported as empty.',
  },
  'xlsx.worksheetLabel': 'Worksheet',
  'xlsx.reading': 'Reading worksheet…',
  'xlsx.emptySheet': 'This worksheet appears to be empty.',
  'xlsx.allIntro': 'Every worksheet becomes a tab in one workbook. Each sheet keeps its own columns, filters and undo history.',
  'xlsx.readAll': 'Read all {count} worksheets',
  'xlsx.readingSheet': 'Reading “{name}” ({done} of {total})…',
  'xlsx.largeWarning': 'This is a large workbook ({cells} cells). Opening all of it may use a lot of memory — you can also import just one worksheet instead.',
  'xlsx.formulasFound': {
    one: '{count} formula cell found — imported as last calculated values; formulas are not kept.',
    other: '{count} formula cells found — imported as last calculated values; formulas are not kept.',
  },
  'xlsx.sheetSkipped': '“{name}” could not be read and will be skipped. {message}',
  'xlsx.empty': 'empty',
  'xlsx.formulasSuffix': '· {count} formulas',
  'xlsx.openWorkbook': 'Open workbook',
} as const;

export type TranslationKey = keyof typeof en;
export type TranslationValue = string | { one: string; other: string };
export type TranslationDict = Record<TranslationKey, TranslationValue>;
