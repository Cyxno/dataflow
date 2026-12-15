<script lang="ts">
    import Button from './ui/Button.svelte';
  import { untrack } from 'svelte';
  import {
    ArrowLeft,
    ArrowRight,
    AlertTriangle,
    Copy,
    Info,
    Loader2,
    Save,
    Trash2,
    X,
  } from 'lucide-svelte';
  import { parseCsvText } from '../lib/csv';
  import {
    analyzeGrid,
    applySmartDetection,
    summarizeDetection,
    type SmartDetectionSummary,
  } from '../lib/formats/smart-import';
  import { formatCount } from '../lib/format';
  import {
    detectFormat,
    hasZipSignature,
    sniffZipEntries,
    type FormatCandidate,
  } from '../lib/formats/detect';
  import type { ArrayHandling } from '../lib/formats/flatten';
  import {
    addImportProfile,
    applyImportProfileRows,
    createImportProfile,
    decodeCsvBytes,
    duplicateImportProfile,
    loadImportProfiles,
    removeImportProfile,
    renameImportProfile,
    SUPPORTED_ENCODINGS,
    type DecimalSeparator,
    type ImportProfile,
    type ImportProfileSettings,
    type ThousandsSeparator,
  } from '../lib/import-profiles';
  import { getImportAdapter } from '../lib/formats/registry';
  import type {
    AdapterHooks,
    ImportProgress,
    ImportResult,
    ImportSheetResult,
    ParseInput,
  } from '../lib/formats/types';
  import { FormatImportError } from '../lib/formats/types';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import type { FormatId } from '../lib/types';
  import { LARGE_WORKBOOK_CELLS } from '../lib/xlsx-import';
  import Dialog from './Dialog.svelte';

  interface Props {
    files: File[];
    append: boolean;
    onDone: (payload: { workbookName: string; sheets: ImportSheetResult[] }) => void;
    onCancel: () => void;
  }
  let { files, append, onDone, onCancel }: Props = $props();

  /* ---------------------------------------------------------------- */
  /* Per-file entries                                                  */
  /* ---------------------------------------------------------------- */

  interface DelimitedCfg {
    delimiterChoice: string;
    customChar: string;
    initialDelimiter: string;
    /** 'auto' | 'none' | 1-based row number as string (Smart Import). */
    headerChoice: string;
    blockIndex: number;
    encoding: string;
    decimalSep: DecimalSeparator;
    thousandsSep: ThousandsSeparator;
    dateFormat: string;
    profileId: string;
    profileNameDraft: string;
    profileFeedback: string | null;
    confirmDeleteProfile: boolean;
  }

  interface XlsxCfg {
    mode: 'all' | 'single';
    probeSheets: { name: string; target?: string }[];
    target: string;
    /** 'auto' | 'none' | 1-based row number as string (Smart Import). */
    headerChoice: string;
    blockIndex: number;
    probeDone: boolean;
    singleResult: ImportResult | null;
    singleError: string | null;
    allResult: ImportResult | null;
    allStatus: 'idle' | 'loading' | 'done' | 'error';
    allError: string | null;
    progress: ImportProgress | null;
  }

  interface JsonCfg {
    rootChoice: string | undefined;
    separatorText: string;
    maxDepth: number;
    arrayHandling: ArrayHandling;
    candidates: string[];
    result: ImportResult | null;
    error: string | null;
    loading: boolean;
    seq: number;
  }

  interface XmlCfg {
    recordChoice: string | undefined;
    candidates: string[];
    counts: Record<string, number>;
    attributePrefix: string;
    separatorText: string;
    maxDepth: number;
    result: ImportResult | null;
    error: string | null;
    loading: boolean;
    seq: number;
  }

  interface OdsCfg {
    selected: Set<string>;
    names: string[];
    result: ImportResult | null;
    status: 'idle' | 'loading' | 'done' | 'error';
    error: string | null;
    progress: ImportProgress | null;
  }

  interface FileEntry {
    file: File;
    name: string;
    baseName: string;
    bytes: ArrayBuffer;
    candidates: FormatCandidate[];
    format: FormatId | null;
    ambiguous: boolean;
    delimited?: DelimitedCfg;
    xlsx?: XlsxCfg;
    json?: JsonCfg;
    xml?: XmlCfg;
    ods?: OdsCfg;
    parseError: string | null;
  }

  let entries = $state<FileEntry[]>([]);
  let activeIdx = $state(0);
  let importing = $state(false);
  let headingEl = $state<HTMLElement | null>(null);
  let initStarted = false;

  const ALL_FORMATS: FormatId[] = ['csv', 'tsv', 'xlsx', 'json', 'xml', 'ods'];

  const FORMAT_LABEL_KEYS = {
    csv: 'format.csv',
    tsv: 'format.tsv',
    json: 'format.json',
    xml: 'format.xml',
    ods: 'format.ods',
    xlsx: 'format.xlsx',
  } as const satisfies Record<FormatId, string>;

  function stripExt(name: string): string {
    return name.replace(/\.[^.]+$/, '') || 'DataFlow data';
  }

  function makeDelimitedCfg(format: FormatId, bytes: ArrayBuffer): DelimitedCfg {
    const text = new TextDecoder().decode(bytes);
    const initial = parseCsvText(text, { locale: getLocale() });
    return {
      delimiterChoice: format === 'tsv' ? '\t' : initial.delimiter,
      customChar: '',
      initialDelimiter: initial.delimiter,
      headerChoice: 'auto',
      blockIndex: 0,
      encoding: 'utf-8',
      decimalSep: 'auto',
      thousandsSep: 'auto',
      dateFormat: '',
      profileId: '',
      profileNameDraft: '',
      profileFeedback: null,
      confirmDeleteProfile: false,
    };
  }

  function initCfg(entry: FileEntry): void {
    const format = entry.format;
    if (!format) return;
    if ((format === 'csv' || format === 'tsv') && !entry.delimited) {
      entry.delimited = makeDelimitedCfg(format, entry.bytes);
    } else if (format === 'xlsx' && !entry.xlsx) {
      entry.xlsx = {
        mode: 'single',
        probeSheets: [],
        target: '',
        headerChoice: 'auto',
        blockIndex: 0,
        probeDone: false,
        singleResult: null,
        singleError: null,
        allResult: null,
        allStatus: 'idle',
        allError: null,
        progress: null,
      };
    } else if (format === 'json' && !entry.json) {
      entry.json = {
        rootChoice: undefined,
        separatorText: '.',
        maxDepth: 16,
        arrayHandling: 'json-string',
        candidates: [],
        result: null,
        error: null,
        loading: false,
        seq: 0,
      };
    } else if (format === 'xml' && !entry.xml) {
      entry.xml = {
        recordChoice: undefined,
        candidates: [],
        counts: {},
        attributePrefix: '@',
        separatorText: '.',
        maxDepth: 16,
        result: null,
        error: null,
        loading: false,
        seq: 0,
      };
    } else if (format === 'ods' && !entry.ods) {
      entry.ods = {
        selected: new Set(),
        names: [],
        result: null,
        status: 'idle',
        error: null,
        progress: null,
      };
    }
  }

  async function ensureAdapter(format: FormatId) {
    if (format === 'xml') {
      const mod = await import('../lib/formats/xml-adapter.js');
      void mod.ensureXmlAdaptersRegistered();
      return new mod.XmlImportAdapter();
    }
    if (format === 'ods') {
      const mod = await import('../lib/formats/ods-adapter.js');
      void mod.ensureOdsAdaptersRegistered();
      return new mod.OdsImportAdapter();
    }
    return getImportAdapter(format);
  }

  $effect(() => {
    if (initStarted) return;
    initStarted = true;
    headingEl?.focus();
    void (async () => {
      const created: FileEntry[] = [];
      for (const file of files) {
        const bytes = await file.arrayBuffer();
        const head = new Uint8Array(bytes.slice(0, 8192));
        const zipEntries = hasZipSignature(head)
          ? await sniffZipEntries(new Uint8Array(bytes))
          : null;
        const candidates = detectFormat({
          fileName: file.name,
          ...(file.type ? { mimeType: file.type } : {}),
          head,
          zipEntries,
        });
        const format = candidates[0]?.format ?? null;
        const ambiguous =
          candidates.length > 1 &&
          (candidates[0]!.confidence === candidates[1]!.confidence ||
            candidates[0]!.confidence === 'low');
        const entry: FileEntry = {
          file,
          name: file.name,
          baseName: stripExt(file.name),
          bytes,
          candidates,
          format,
          ambiguous,
          parseError: null,
        };
        initCfg(entry);
        created.push(entry);
      }
      entries = created;
      activeIdx = 0;
    })();
  });

  // Escape cancels the session (non-destructive: nothing imported yet).
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const active = $derived(entries[activeIdx] ?? null);

  function setFormat(entry: FileEntry, format: FormatId | null): void {
    entry.format = format;
    entry.parseError = null;
    if (format) initCfg(entry);
  }

  function removeEntry(idx: number): void {
    entries = entries.filter((_, i) => i !== idx);
    if (entries.length === 0) {
      onCancel();
      return;
    }
    if (activeIdx >= entries.length) activeIdx = entries.length - 1;
  }

  /* ---------------------------------------------------------------- */
  /* Delimited preview (port of the ImportPreview reactive logic)    */
  /* ---------------------------------------------------------------- */

  let profiles = $state<ImportProfile[]>(loadImportProfiles());

  function effectiveDelimiter(cfg: DelimitedCfg): string {
    if (cfg.delimiterChoice === '__custom__') {
      return cfg.customChar.length === 1 ? cfg.customChar : cfg.initialDelimiter;
    }
    return cfg.delimiterChoice;
  }

  /** Smart Import choice → adapter-style selection (0-based header row). */
  function headerChoiceSelection(choice: string): { headerRow?: number | null } {
    if (choice === 'none') return { headerRow: null };
    if (choice === 'auto') return {};
    const n = Number(choice);
    return Number.isFinite(n) && n >= 1 ? { headerRow: n - 1 } : {};
  }

  function delimitedPreview(entry: FileEntry) {
    const cfg = entry.delimited!;
    const text = decodeCsvBytes(entry.bytes, cfg.encoding);
    const delim = effectiveDelimiter(cfg);
    const parsed = parseCsvText(text, { delimiter: delim, locale: getLocale() });
    const detection = analyzeGrid(parsed.rows);
    const blockIndex = Math.min(cfg.blockIndex, Math.max(0, detection.blocks.length - 1));
    const applied = applySmartDetection(parsed.rows, detection, {
      ...headerChoiceSelection(cfg.headerChoice),
      blockIndex,
    });
    const settings: ImportProfileSettings = {
      format: entry.format === 'tsv' ? 'tsv' : 'csv',
      delimiter: delim,
      hasHeader: applied.usedHeaderRow !== null,
      encoding: cfg.encoding,
      decimalSeparator: cfg.decimalSep,
      thousandsSeparator: cfg.thousandsSep,
      dateFormat: cfg.dateFormat,
    };
    return {
      parsed,
      detection,
      summary: summarizeDetection(detection, blockIndex, applied.usedHeaderRow),
      usedHeaderRow: applied.usedHeaderRow,
      labels: applied.labels,
      dataRows: applyImportProfileRows(applied.dataRows, settings),
      settings,
    };
  }

  const delimPreview = $derived(
    active && (active.format === 'csv' || active.format === 'tsv') && active.delimited
      ? delimitedPreview(active)
      : null,
  );

  function activeProfile(entry: FileEntry): ImportProfile | null {
    return profiles.find((p) => p.id === entry.delimited?.profileId) ?? null;
  }

  function profileModified(entry: FileEntry): boolean {
    const cfg = entry.delimited!;
    const p = activeProfile(entry);
    if (!p) return false;
    return (
      (p.format !== undefined && p.format !== entry.format) ||
      (p.delimiter !== 'auto' && p.delimiter !== effectiveDelimiter(cfg)) ||
      (p.hasHeader !== null && p.hasHeader !== delimitedPreview(entry).settings.hasHeader) ||
      p.encoding !== cfg.encoding ||
      p.decimalSeparator !== cfg.decimalSep ||
      p.thousandsSeparator !== cfg.thousandsSep ||
      p.dateFormat !== cfg.dateFormat
    );
  }

  function selectProfile(entry: FileEntry, id: string): void {
    const cfg = entry.delimited!;
    cfg.profileId = id;
    cfg.profileFeedback = null;
    if (!id) {
      cfg.delimiterChoice = entry.format === 'tsv' ? '\t' : cfg.initialDelimiter;
      cfg.customChar = '';
      cfg.headerChoice = 'auto';
      cfg.blockIndex = 0;
      cfg.decimalSep = 'auto';
      cfg.thousandsSep = 'auto';
      cfg.dateFormat = '';
      cfg.encoding = 'utf-8';
      cfg.profileNameDraft = '';
      return;
    }
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    if (p.delimiter === 'auto') {
      cfg.delimiterChoice = parseCsvText(decodeCsvBytes(entry.bytes, cfg.encoding), {
        locale: getLocale(),
      }).delimiter;
    } else if ([',', ';', '\t', '|'].includes(p.delimiter)) {
      cfg.delimiterChoice = p.delimiter;
    } else {
      cfg.delimiterChoice = '__custom__';
      cfg.customChar = p.delimiter;
    }
    // Legacy profiles store a boolean: false pins "no header", true
    // defers to Smart Import Detection on this file ('auto').
    if (p.hasHeader === false) cfg.headerChoice = 'none';
    else if (p.hasHeader === true) cfg.headerChoice = 'auto';
    cfg.decimalSep = p.decimalSeparator;
    cfg.thousandsSep = p.thousandsSeparator;
    cfg.dateFormat = p.dateFormat;
    cfg.encoding = p.encoding;
    cfg.profileNameDraft = p.name;
  }

  function saveCurrentAsProfile(entry: FileEntry): void {
    const cfg = entry.delimited!;
    const name = cfg.profileNameDraft.trim();
    if (!name) {
      cfg.profileFeedback = t('importprof.nameRequired');
      return;
    }
    const settings = delimPreview && entry === active ? delimPreview.settings : null;
    const profile = createImportProfile(name, {
      format: entry.format === 'tsv' ? 'tsv' : 'csv',
      delimiter: settings?.delimiter ?? effectiveDelimiter(cfg),
      hasHeader: settings?.hasHeader ?? false,
      encoding: cfg.encoding,
      decimalSeparator: cfg.decimalSep,
      thousandsSeparator: cfg.thousandsSep,
      dateFormat: cfg.dateFormat,
    });
    profiles = addImportProfile(profiles, profile);
    cfg.profileId = profile.id;
    cfg.profileFeedback = t('importprof.saved');
  }

  function duplicateActiveProfile(entry: FileEntry): void {
    const cfg = entry.delimited!;
    if (!cfg.profileId) return;
    const before = new Set(profiles.map((p) => p.id));
    profiles = duplicateImportProfile(profiles, cfg.profileId);
    const copy = profiles.find((p) => !before.has(p.id));
    if (copy) {
      cfg.profileId = copy.id;
      cfg.profileNameDraft = copy.name;
    }
  }

  /* ---------------------------------------------------------------- */
  /* XLSX probe / parse (port of XlsxPreview flow)                     */
  /* ---------------------------------------------------------------- */

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'xlsx' || !entry.xlsx || entry.xlsx.probeDone) return;
    const cfg = entry.xlsx;
    untrack(() => {
      void (async () => {
        try {
          const adapter = await ensureAdapter('xlsx');
          const probe = await adapter.probe({
            fileName: entry.name,
            bytes: entry.bytes,
            locale: getLocale(),
          });
          cfg.mode = probe.sheets.length > 1 ? 'all' : 'single';
          cfg.target = probe.sheets[0]?.target ?? '';
          cfg.probeSheets = probe.sheets;
          cfg.probeDone = true;
        } catch (e) {
          cfg.singleError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
          cfg.probeDone = true;
        }
      })();
    });
  });

  function xlsxProbeSheets(entry: FileEntry): { name: string; target?: string }[] {
    return entry.xlsx?.probeSheets ?? [];
  }

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'xlsx' || !entry.xlsx) return;
    const cfg = entry.xlsx;
    // Track only the option primitives; result writes stay untracked
    // so they cannot retrigger this effect in a loop.
    const mode = cfg.mode;
    const target = cfg.target;
    const headerChoice = cfg.headerChoice;
    const blockIndex = cfg.blockIndex;
    if (mode !== 'single' || !target) return;
    untrack(() => {
      void (async () => {
        try {
          const adapter = await ensureAdapter('xlsx');
          const result = await adapter.parse(
            {
              fileName: entry.name,
              data: new Uint8Array(entry.bytes),
              options: {
                locale: getLocale(),
                mode: 'single',
                target,
                ...xlsxChoiceOptions(headerChoice),
                ...(blockIndex > 0 ? { blockIndex } : {}),
              },
            },
            {},
          );
          cfg.singleResult = result;
          cfg.singleError = null;
        } catch (e) {
          cfg.singleError = e instanceof Error ? e.message : t('xlsx.worksheetUnreadable');
          cfg.singleResult = null;
        }
      })();
    });
  });

  /** Smart Import header choice → adapter option fragment. */
  function xlsxChoiceOptions(choice: string): { headerRow?: number } {
    if (choice === 'none') return { headerRow: 0 };
    if (choice === 'auto') return {};
    const n = Number(choice);
    return Number.isFinite(n) && n >= 1 ? { headerRow: n } : {};
  }

  async function readAllXlsx(entry: FileEntry): Promise<void> {
    const cfg = entry.xlsx!;
    cfg.allStatus = 'loading';
    cfg.allError = null;
    cfg.allResult = null;
    try {
      const adapter = await ensureAdapter('xlsx');
      const result = await adapter.parse(
        {
          fileName: entry.name,
          data: new Uint8Array(entry.bytes),
          options: { locale: getLocale(), mode: 'all', ...xlsxChoiceOptions(cfg.headerChoice) },
        },
        {
          onProgress: (p) => {
            cfg.progress = p;
          },
        },
      );
      cfg.allResult = result;
      cfg.allStatus = 'done';
    } catch (e) {
      cfg.allStatus = 'error';
      cfg.allError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
    }
  }

  const xlsxAllFormulaCells = $derived(
    active?.xlsx?.allResult
      ? active.xlsx.allResult.sheets.reduce((s, sh) => s + (sh.stats?.formulaCells ?? 0), 0)
      : 0,
  );
  const xlsxAllLarge = $derived(
    (active?.xlsx?.allResult?.totalCells ?? 0) > LARGE_WORKBOOK_CELLS,
  );

  /* ---------------------------------------------------------------- */
  /* JSON / XML probe + parse effects (ported preview logic)          */
  /* ---------------------------------------------------------------- */

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'json' || !entry.json) return;
    const cfg = entry.json;
    untrack(() => {
      void (async () => {
        try {
          const probe = await getImportAdapter('json').probe({
            fileName: entry.name,
            bytes: entry.bytes,
            locale: getLocale(),
          });
          if (entry.json === cfg) cfg.candidates = probe.recordCandidates ?? [];
        } catch {
          /* parse effect surfaces the error */
        }
      })();
    });
  });

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'json' || !entry.json) return;
    const cfg = entry.json;
    const rootChoice = cfg.rootChoice;
    const separatorText = cfg.separatorText;
    const maxDepth = cfg.maxDepth;
    const arrayHandling = cfg.arrayHandling;
    untrack(() => {
      const seq = ++cfg.seq;
      cfg.loading = true;
      cfg.error = null;
      void (async () => {
        try {
          const result = await getImportAdapter('json').parse({
            fileName: entry.name,
            text: new TextDecoder().decode(entry.bytes),
            options: {
              locale: getLocale(),
            ...(rootChoice !== undefined ? { rootPath: rootChoice } : {}),
              separator: separatorText.length === 1 ? separatorText : '.',
              maxDepth,
              arrayHandling,
            },
          }, {});
          if (cfg.seq !== seq) return;
          cfg.result = result;
        } catch (e) {
          if (cfg.seq !== seq) return;
          cfg.result = null;
          cfg.error = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
        } finally {
          if (cfg.seq === seq) cfg.loading = false;
        }
      })();
    });
  });

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'xml' || !entry.xml) return;
    const cfg = entry.xml;
    untrack(() => {
      void (async () => {
        try {
          const adapter = await ensureAdapter('xml');
          const probe = await adapter.probe({ fileName: entry.name, bytes: entry.bytes, locale: getLocale() });
          if (entry.xml === cfg) {
            cfg.candidates = probe.recordCandidates ?? [];
            cfg.counts = probe.recordCandidateCounts ?? {};
          }
        } catch {
          /* parse effect surfaces the error */
        }
      })();
    });
  });

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'xml' || !entry.xml) return;
    const cfg = entry.xml;
    const recordChoice = cfg.recordChoice;
    const attributePrefixText = cfg.attributePrefix;
    const separatorText = cfg.separatorText;
    const maxDepth = cfg.maxDepth;
    untrack(() => {
      const seq = ++cfg.seq;
      cfg.loading = true;
      cfg.error = null;
      void (async () => {
        try {
          const adapter = await ensureAdapter('xml');
          const prefix =
            attributePrefixText.length >= 1 &&
            attributePrefixText.length <= 8 &&
            !/[\s<>&"']/u.test(attributePrefixText)
              ? attributePrefixText
              : '@';
          const result = await adapter.parse({
            fileName: entry.name,
            text: new TextDecoder().decode(entry.bytes),
            options: {
              locale: getLocale(),
              ...(recordChoice !== undefined ? { recordPath: recordChoice } : {}),
              attributePrefix: prefix,
              separator: separatorText.length === 1 ? separatorText : '.',
              maxDepth,
            },
          }, {});
          if (cfg.seq !== seq) return;
          cfg.result = result;
        } catch (e) {
          if (cfg.seq !== seq) return;
          cfg.result = null;
          cfg.error = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
        } finally {
          if (cfg.seq === seq) cfg.loading = false;
        }
      })();
    });
  });

  /* ---------------------------------------------------------------- */
  /* ODS probe (parse on explicit read, XlsxPreview-style)            */
  /* ---------------------------------------------------------------- */

  $effect(() => {
    const entry = active;
    if (!entry || entry.format !== 'ods' || !entry.ods || entry.ods.names.length > 0) return;
    const cfg = entry.ods;
    untrack(() => {
      void (async () => {
        try {
          const adapter = await ensureAdapter('ods');
          const probe = await adapter.probe({ fileName: entry.name, bytes: entry.bytes, locale: getLocale() });
          if (entry.ods === cfg) {
            cfg.names = probe.sheets.map((s) => s.name);
            cfg.selected = new Set(cfg.names);
          }
        } catch (e) {
          cfg.error = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
        }
      })();
    });
  });

  async function readOds(entry: FileEntry): Promise<void> {
    const cfg = entry.ods!;
    cfg.status = 'loading';
    cfg.error = null;
    cfg.result = null;
    try {
      const adapter = await ensureAdapter('ods');
      const result = await adapter.parse(
        {
          fileName: entry.name,
          bytes: entry.bytes,
          options: { locale: getLocale(), includeSheets: [...cfg.selected] },
        },
        {
          onProgress: (p) => {
            cfg.progress = p;
          },
        },
      );
      cfg.result = result;
      cfg.status = 'done';
    } catch (e) {
      cfg.status = 'error';
      cfg.error = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
    }
  }

  function toggleOdsSheet(entry: FileEntry, name: string, checked: boolean): void {
    const cfg = entry.ods!;
    const next = new Set(cfg.selected);
    if (checked) next.add(name);
    else next.delete(name);
    cfg.selected = next;
    cfg.result = null;
    cfg.status = 'idle';
  }

  /* ---------------------------------------------------------------- */
  /* Confirm readiness + import                                        */
  /* ---------------------------------------------------------------- */

  function entryReady(entry: FileEntry): boolean {
    if (!entry.format) return false;
    switch (entry.format) {
      case 'csv':
      case 'tsv':
        return entry.delimited !== undefined && delimitedPreview(entry).parsed.errors.length === 0;
      case 'xlsx': {
        const cfg = entry.xlsx;
        if (!cfg) return false;
        return cfg.mode === 'all' ? cfg.allStatus === 'done' : cfg.singleResult !== null;
      }
      case 'json':
        return entry.json?.result != null;
      case 'xml':
        return entry.xml?.result != null;
      case 'ods':
        return entry.ods?.result != null;
    }
  }

  const canConfirm = $derived(
    !importing &&
      entries.length > 0 &&
      entries.every((e) => e.format !== null) &&
      (active ? entryReady(active) : false),
  );

  const confirmTestId = $derived.by(() => {
    const f = active?.format;
    if (f === 'xlsx') return active?.xlsx?.mode === 'all' ? 'open-workbook-all' : 'open-editor-xlsx';
    if (f === 'json') return 'open-editor-json';
    if (f === 'xml') return 'open-editor-xml';
    if (f === 'ods') return 'open-workbook-ods';
    return 'open-editor';
  });

  async function parseEntryFully(entry: FileEntry, hooks: AdapterHooks): Promise<ImportSheetResult[]> {
    const format = entry.format!;
    if (format === 'csv' || format === 'tsv') {
      const preview = delimitedPreview(entry);
      if (preview.parsed.errors.length > 0) {
        throw new FormatImportError(preview.parsed.errors.join(' '));
      }
      return [
        {
          name: entry.baseName,
          labels: preview.labels,
          dataRows: preview.dataRows,
          source: { format },
        },
      ];
    }
    const adapter = await ensureAdapter(format);
    let input: ParseInput;
    if (format === 'xlsx') {
      const cfg = entry.xlsx!;
      if (cfg.mode === 'all' && cfg.allResult) return cfg.allResult.sheets;
      input = {
        fileName: entry.name,
        data: new Uint8Array(entry.bytes),
        options:
          cfg.mode === 'all'
            ? { locale: getLocale(), mode: 'all', ...xlsxChoiceOptions(cfg.headerChoice) }
            : {
                locale: getLocale(),
                mode: 'single',
                target: cfg.target,
                ...xlsxChoiceOptions(cfg.headerChoice),
                ...(cfg.blockIndex > 0 ? { blockIndex: cfg.blockIndex } : {}),
              },
      };
    } else if (format === 'json') {
      const cfg = entry.json!;
      input = {
        fileName: entry.name,
        text: new TextDecoder().decode(entry.bytes),
        options: {
          locale: getLocale(),
          ...(cfg.rootChoice !== undefined ? { rootPath: cfg.rootChoice } : {}),
          separator: cfg.separatorText.length === 1 ? cfg.separatorText : '.',
          maxDepth: cfg.maxDepth,
          arrayHandling: cfg.arrayHandling,
        },
      };
    } else if (format === 'xml') {
      const cfg = entry.xml!;
      const prefix =
        cfg.attributePrefix.length >= 1 &&
        cfg.attributePrefix.length <= 8 &&
        !/[\s<>&"']/u.test(cfg.attributePrefix)
          ? cfg.attributePrefix
          : '@';
      input = {
        fileName: entry.name,
        text: new TextDecoder().decode(entry.bytes),
        options: {
          locale: getLocale(),
          ...(cfg.recordChoice !== undefined ? { recordPath: cfg.recordChoice } : {}),
          attributePrefix: prefix,
          separator: cfg.separatorText.length === 1 ? cfg.separatorText : '.',
          maxDepth: cfg.maxDepth,
        },
      };
    } else {
      const cfg = entry.ods!;
      if (cfg.result && cfg.status === 'done') return cfg.result.sheets;
      input = {
        fileName: entry.name,
        bytes: entry.bytes,
        options: { locale: getLocale(), includeSheets: [...cfg.selected] },
      };
    }
    const result = await adapter.parse(input, hooks);
    return result.sheets;
  }

  /* Smart Import Detection helpers (preview panel + choices) */

  function rangeLastRow(label: string): number | null {
    const m = label.match(/(\d+)$/);
    return m ? Number(m[1]) : null;
  }

  function smartRowOptions(d: SmartDetectionSummary): number[] {
    const last = rangeLastRow(d.rangeLabel);
    const start = d.contentFirstRow;
    const end = Math.min(last ?? start + 11, start + 24);
    const out: number[] = [];
    for (let r = start; r <= end; r++) out.push(r);
    return out;
  }

  function smartConfidenceClass(confidence: string): string {
    if (confidence === 'high') return 'text-success';
    if (confidence === 'medium') return 'text-warning';
    return 'text-danger';
  }

  async function confirmImport(): Promise<void> {
    importing = true;
    const sheetsAll: ImportSheetResult[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      try {
        const sheets = await parseEntryFully(entry, {
          onProgress: () => undefined,
        });
        sheetsAll.push(...sheets);
      } catch (e) {
        entry.parseError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
        activeIdx = i;
        importing = false;
        return;
      }
    }
    importing = false;
    onDone({ workbookName: entries[0]?.baseName ?? 'DataFlow data', sheets: sheetsAll });
  }
</script>

{#snippet smartPanel(d: SmartDetectionSummary, usedHeaderRow: number | null)}
  <div class="mt-4 rounded-panel border border-line bg-surface p-4" data-testid="smart-detection-panel">
    <h3 class="text-sm font-semibold text-fg">{t('smart.panelTitle')}</h3>
    <dl class="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      <div>
        <dt class="text-xs text-muted">{t('smart.detectedRange')}</dt>
        <dd class="font-mono font-medium text-fg">{d.rangeLabel}</dd>
      </div>
      <div>
        <dt class="text-xs text-muted">{t('smart.headerRowLabel')}</dt>
        <dd class="font-medium text-fg">{usedHeaderRow ?? '—'}</dd>
      </div>
      <div>
        <dt class="text-xs text-muted">{t('smart.firstDataRowLabel')}</dt>
        <dd class="font-medium text-fg">{d.firstDataRow}</dd>
      </div>
      <div>
        <dt class="text-xs text-muted">{t('smart.confidenceLabel')}</dt>
        <dd class="font-medium {smartConfidenceClass(d.confidence)}">
          {d.confidence === 'high' ? t('smart.confidenceHigh') : d.confidence === 'medium' ? t('smart.confidenceMedium') : t('smart.confidenceLow')}
        </dd>
      </div>
    </dl>
    {#if d.skippedRowsAbove > 0}
      <p class="mt-2 text-xs text-muted" role="status">{t('smart.preambleSkipped', { count: d.skippedRowsAbove })}</p>
    {/if}
    {#if d.blockCount > 1}
      <p class="mt-1 text-xs text-warning" role="status">{t('smart.blocksFound', { count: d.blockCount })}</p>
    {/if}
  </div>
{/snippet}

{#snippet smartHeaderSelect(d: SmartDetectionSummary, value: string, onChange: (v: string) => void)}
  <label class="text-sm">
    <span class="mb-1 block font-medium text-fg">{t('smart.headerChoice')}</span>
    <select
      value={value}
      onchange={(e) => onChange((e.currentTarget as HTMLSelectElement).value)}
      class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg"
      data-testid="smart-header-row-select"
      aria-label={t('smart.headerChoice')}
    >
      <option value="auto">{d.detectedHeaderRow !== null ? t('smart.headerAuto', { row: d.detectedHeaderRow }) : t('smart.headerAutoNone')}</option>
      <option value="none">{t('smart.noHeader')}</option>
      {#each smartRowOptions(d) as r (r)}
        <option value={String(r)}>{t('smart.rowOption', { row: r })}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet smartBlockSelect(d: SmartDetectionSummary, value: number, onChange: (n: number) => void)}
  {#if d.blockCount > 1}
    <label class="text-sm">
      <span class="mb-1 block font-medium text-fg">{t('smart.blockChoice')}</span>
      <select
        value={value}
        onchange={(e) => onChange(Number((e.currentTarget as HTMLSelectElement).value))}
        class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg"
        data-testid="smart-block-select"
        aria-label={t('smart.blockChoice')}
      >
        {#each d.blocks as b (b.index)}
          <option value={b.index}>{t('smart.blockChoice')} {b.index + 1} · {b.rangeLabel}</option>
        {/each}
      </select>
    </label>
  {/if}
{/snippet}

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button
      class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg"
      onclick={onCancel}
    >
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 tabindex="-1" bind:this={headingEl} class="mt-3 text-2xl font-bold tracking-tight text-fg outline-none">
      {active?.format === 'xlsx' ? t('xlsx.checkExcel') : t('preview.checkFile')}
    </h1>
    <p class="mt-1 text-sm text-muted">
      {append ? t('wizard.appendNote') : t('wizard.newWorkbookNote')}
    </p>
  </div>

  <!-- File list + detection -->
  <div class="mt-6 rounded-panel border border-line bg-surface p-4">
    <h2 class="mb-2 text-sm font-semibold text-fg">{t('wizard.files')}</h2>
    <ul class="space-y-2">
      {#each entries as entry, idx (entry.name + idx)}
        <li
          class="flex flex-wrap items-center gap-2 rounded-control border px-3 py-2 {idx === activeIdx ? 'border-accent bg-accentsoft' : 'border-line'}"
        >
          <button
            class="min-w-0 flex-1 truncate text-left text-sm font-medium text-fg"
            onclick={() => (activeIdx = idx)}
            aria-current={idx === activeIdx ? 'true' : undefined}
          >
            {entry.name}
          </button>
          <label class="flex items-center gap-1.5 text-xs text-muted">
            <span class="sr-only">{t('wizard.chooseFormat')}</span>
            <select
              value={entry.format ?? ''}
              onchange={(e) => setFormat(entry, (e.currentTarget.value || null) as FormatId | null)}
              class="rounded-control border border-line bg-surface px-2 py-1.5 text-sm text-fg"
              data-testid="import-format-select"
              aria-label={t('wizard.chooseFormat')}
            >
              <option value="" disabled>{t('wizard.chooseFormat')}</option>
              {#each ALL_FORMATS as f (f)}
                <option value={f}>{t(FORMAT_LABEL_KEYS[f])}</option>
              {/each}
            </select>
          </label>
          <button
            class="rounded-control p-2 text-muted hover:bg-surface2 hover:text-fg"
            onclick={() => removeEntry(idx)}
            aria-label={t('wizard.removeFile')}
            data-testid="import-remove-file"
          >
            <X size={15} />
          </button>
          {#if entry.ambiguous}
            <span class="w-full text-xs text-warning" role="status">{t('wizard.ambiguous')}</span>
          {/if}
        </li>
      {/each}
    </ul>
    {#if entries.length > 0}
      <p class="mt-2 text-xs text-muted">{t('wizard.detectedNote')}</p>
    {/if}
    {#if entries.length > 1}
      <p class="mt-3 text-xs text-muted">{t('wizard.multiNote')}</p>
    {/if}
  </div>

  {#if active}
    {@const entry = active}

    {#if entry.format === null}
      <div class="mt-4 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="alert">
        <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('wizard.unsupportedFile')}</p>
      </div>
    {/if}

    {#if entry.parseError}
      <div class="mt-4 rounded-panel border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
        <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
        <p class="mt-1">{entry.parseError}</p>
      </div>
    {/if}

    <!-- CSV / TSV panel (ported ImportPreview) -->
    {#if (entry.format === 'csv' || entry.format === 'tsv') && entry.delimited && delimPreview}
      {@const cfg = entry.delimited}
      {@const preview = delimPreview}
      {#if preview.parsed.errors.length > 0}
        <div class="mt-4 rounded-panel border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
          <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
          {#each preview.parsed.errors as e (e)}<p class="mt-1">{e}</p>{/each}
        </div>
      {/if}
      {#if preview.parsed.warnings.length > 0}
        <div class="mt-4 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
          {#each preview.parsed.warnings as w (w)}<p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>{/each}
        </div>
      {/if}

      <div class="mt-6 flex flex-wrap items-end gap-4 rounded-panel border border-line bg-surface p-4">
        <label class="text-sm">
          <span class="mb-1 block font-medium text-fg">{t('preview.separator')}</span>
          <select bind:value={cfg.delimiterChoice} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="delimiter-select">
            <option value=",">{t('delim.comma')}</option>
            <option value=";">{t('delim.semicolon')}</option>
            <option value={'\t'}>{t('delim.tab')}</option>
            <option value="|">{t('delim.pipe')}</option>
            <option value="__custom__">{t('importprof.custom')}</option>
          </select>
        </label>
        {#if cfg.delimiterChoice === '__custom__'}
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">{t('preview.separator')}</span>
            <input bind:value={cfg.customChar} maxlength="1" class="w-14 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="custom-delimiter-input" aria-label={t('preview.separator')} />
          </label>
        {/if}
        {@render smartHeaderSelect(preview.summary, cfg.headerChoice, (v) => (cfg.headerChoice = v))}
        {@render smartBlockSelect(preview.summary, cfg.blockIndex, (n) => (cfg.blockIndex = n))}
      </div>
      {#if preview.summary.rangeLabel}
        {@render smartPanel(preview.summary, preview.usedHeaderRow)}
      {/if}
      {#if cfg.delimiterChoice === '__custom__' && cfg.customChar.length !== 1}
        <p class="mt-2 text-sm text-warning" role="status">{t('importprof.invalidDelimiter')}</p>
      {/if}

      <div class="mt-4 rounded-panel border border-line bg-surface p-4" data-testid="import-profile-box">
        <div class="flex flex-wrap items-end gap-3">
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">{t('importprof.title')}</span>
            <select
              value={cfg.profileId}
              onchange={(e) => selectProfile(entry, (e.currentTarget as HTMLSelectElement).value)}
              class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg"
              data-testid="import-profile-select"
            >
              <option value="">{t('importprof.auto')}</option>
              {#each profiles as p (p.id)}
                <option value={p.id}>{p.name}</option>
              {/each}
            </select>
          </label>
          {#if activeProfile(entry)}
            <label class="text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.namePh')}</span>
              <input bind:value={cfg.profileNameDraft} onblur={() => {
                const p = activeProfile(entry);
                if (p) profiles = renameImportProfile(profiles, p.id, cfg.profileNameDraft);
              }} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-profile-name" />
            </label>
            <button class="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2" onclick={() => duplicateActiveProfile(entry)} data-testid="import-profile-duplicate">
              <Copy size={14} /> {t('importprof.duplicate')}
            </button>
            <button class="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-sm font-medium text-danger hover:bg-dangersoft" onclick={() => (cfg.confirmDeleteProfile = true)} data-testid="import-profile-delete">
              <Trash2 size={14} /> {t('importprof.delete')}
            </button>
            {#if profileModified(entry)}
              <span class="rounded-full bg-warningsoft px-2 py-0.5 text-xs font-medium text-warning">{t('importprof.modified')}</span>
            {/if}
          {:else}
            <label class="text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.namePh')}</span>
              <input bind:value={cfg.profileNameDraft} placeholder={t('importprof.namePh')} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-profile-name" />
            </label>
            <button class="inline-flex items-center gap-1.5 rounded-control bg-accent px-3 py-2 text-sm font-semibold text-accentfg hover:opacity-90" onclick={() => saveCurrentAsProfile(entry)} data-testid="import-profile-save">
              <Save size={14} /> {t('importprof.saveAs')}
            </button>
          {/if}
        </div>
        <div class="mt-3 flex flex-wrap items-end gap-3">
          <label class="text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.decimal')}</span>
            <select bind:value={cfg.decimalSep} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-decimal-select">
              <option value="auto">{t('importprof.dateAuto')}</option>
              <option value=",">,</option>
              <option value=".">.</option>
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.thousands')}</span>
            <select bind:value={cfg.thousandsSep} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-thousands-select">
              <option value="auto">{t('importprof.dateAuto')}</option>
              <option value=".">.</option>
              <option value=",">,</option>
              <option value=" "> </option>
              <option value="">{t('importprof.thousandsNone')}</option>
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.dateFormat')}</span>
            <input bind:value={cfg.dateFormat} placeholder={t('importprof.dateAuto')} class="w-36 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-date-format-input" />
          </label>
          <label class="text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.encoding')}</span>
            <select bind:value={cfg.encoding} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-encoding-select">
              {#each SUPPORTED_ENCODINGS as enc (enc)}
                <option value={enc}>{enc}</option>
              {/each}
            </select>
          </label>
        </div>
        {#if cfg.profileFeedback}
          <p class="mt-2 text-sm {cfg.profileFeedback === t('importprof.saved') ? 'text-success' : 'text-warning'}" role="status">{cfg.profileFeedback}</p>
        {/if}
      </div>

      <Dialog
        open={cfg.confirmDeleteProfile}
        title={t('importprof.deleteTitle')}
        confirmLabel={t('importprof.delete')}
        danger
        onConfirm={() => {
          const p = activeProfile(entry);
          if (p) {
            profiles = removeImportProfile(profiles, p.id);
            selectProfile(entry, '');
          }
          cfg.confirmDeleteProfile = false;
        }}
        onCancel={() => (cfg.confirmDeleteProfile = false)}
      >
        <p class="text-sm text-muted">{activeProfile(entry) ? t('importprof.deleteMsg', { name: activeProfile(entry)!.name }) : ''}</p>
      </Dialog>

      <div class="mt-4 overflow-auto rounded-panel border border-line bg-surface">
        <table class="min-w-full border-collapse text-sm">
          <thead>
            <tr class="bg-surface2">
              <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
              {#each preview.labels as label, i (i)}
                <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">
                  {preview.usedHeaderRow !== null ? label : t('preview.columnN', { n: i + 1 })}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each preview.dataRows.slice(0, 8) as row, ri (ri)}
              <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}>
                <td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>
                {#each row as cell, ci (ci)}
                  <td class="max-w-56 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>
                    {#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        {#if preview.dataRows.length > 8}
          <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: 8, total: formatCount(preview.dataRows.length, getLocaleTag()) })}</p>
        {/if}
      </div>
    {/if}

    <!-- XLSX panel (ported XlsxPreview) -->
    {#if entry.format === 'xlsx' && entry.xlsx}
      {@const cfg = entry.xlsx}
      {@const probeSheets = xlsxProbeSheets(entry)}
      <p class="mt-4 text-sm text-muted">
        {t('xlsx.sheetsFound', { count: formatCount(probeSheets.length, getLocaleTag()) })}
      </p>
      {#if probeSheets.length > 1}
        <div class="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label={t('xlsx.importMode')}>
          <button class="rounded-control border px-4 py-2 text-sm font-medium {cfg.mode === 'all' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}" onclick={() => (cfg.mode = 'all')} role="radio" aria-checked={cfg.mode === 'all'} data-testid="import-mode-all">
            {t('xlsx.importAll')}
          </button>
          <button class="rounded-control border px-4 py-2 text-sm font-medium {cfg.mode === 'single' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}" onclick={() => (cfg.mode = 'single')} role="radio" aria-checked={cfg.mode === 'single'} data-testid="import-mode-single">
            {t('xlsx.importSingle')}
          </button>
        </div>
      {/if}

      {#if cfg.mode === 'single'}
        {#if cfg.singleError}
          <div class="mt-4 rounded-panel border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
            <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('xlsx.worksheetUnreadable')}</p>
            <p class="mt-1">{cfg.singleError}</p>
          </div>
        {/if}
        <div class="mt-4 flex flex-wrap items-end gap-4 rounded-panel border border-line bg-surface p-4">
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">{t('xlsx.worksheetLabel')}</span>
            <select bind:value={cfg.target} onchange={() => { cfg.blockIndex = 0; }} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="sheet-select">
              {#each probeSheets as s (s.target)}
                <option value={s.target}>{s.name}</option>
              {/each}
            </select>
          </label>
          {#if cfg.singleResult?.sheets[0]?.detection}
            {@render smartHeaderSelect(cfg.singleResult.sheets[0].detection, cfg.headerChoice, (v) => (cfg.headerChoice = v))}
            {@render smartBlockSelect(cfg.singleResult.sheets[0].detection, cfg.blockIndex, (n) => (cfg.blockIndex = n))}
          {/if}
        </div>
        {#if cfg.singleResult?.sheets[0]?.detection?.rangeLabel}
          {@render smartPanel(cfg.singleResult.sheets[0].detection, cfg.singleResult.sheets[0].detection.headerRow)}
        {/if}
        {#if cfg.singleResult?.sheets[0] && cfg.singleResult.sheets[0].labels.length === 0}
          <div class="mt-4 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="alert" data-testid="smart-empty-sheet">
            <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {cfg.singleResult.sheets[0].detection?.styledOnly ? t('smart.styledOnly', { name: cfg.singleResult.sheets[0].name }) : t('smart.emptySheet', { name: cfg.singleResult.sheets[0].name })}</p>
          </div>
        {/if}
        {#if cfg.singleResult?.sheets[0] && ((cfg.singleResult.sheets[0].stats?.formulaCells ?? 0) > 0 || (cfg.singleResult.sheets[0].stats?.errorCells ?? 0) > 0)}
          <div class="mt-4 space-y-1 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
            {#if (cfg.singleResult.sheets[0].stats?.formulaCells ?? 0) > 0}
              <p class="flex gap-2">
                <Info size={15} class="mt-0.5 shrink-0" />
                <span>
                  {t('xlsx.formulaNote', { count: formatCount(cfg.singleResult.sheets[0].stats!.formulaCells!, getLocaleTag()) })}
                  {#if (cfg.singleResult.sheets[0].stats?.formulaWithoutValue ?? 0) > 0}
                    {t('xlsx.formulaNoValue', { count: formatCount(cfg.singleResult.sheets[0].stats!.formulaWithoutValue!, getLocaleTag()) })}
                  {/if}
                </span>
              </p>
            {/if}
            {#if (cfg.singleResult.sheets[0].stats?.errorCells ?? 0) > 0}
              <p class="flex gap-2">
                <Info size={15} class="mt-0.5 shrink-0" />
                <span>{t('xlsx.errorCells', { count: formatCount(cfg.singleResult.sheets[0].stats!.errorCells!, getLocaleTag()) })}</span>
              </p>
            {/if}
          </div>
        {/if}
        {#if cfg.singleResult?.sheets[0]}
          {@const sheet = cfg.singleResult.sheets[0]}
          <div class="mt-4 overflow-auto rounded-panel border border-line bg-surface">
            <table class="min-w-full border-collapse text-sm">
              <thead>
                <tr class="bg-surface2">
                  <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
                  {#each sheet.labels as label, i (i)}
                    <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">{label}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each sheet.dataRows.slice(0, 8) as row, ri (ri)}
                  <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}>
                    <td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>
                    {#each row as cell, ci (ci)}
                      <td class="max-w-56 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>
                        {#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      {:else}
        <div class="mt-4 rounded-panel border border-line bg-surface p-4">
          <p class="text-sm leading-relaxed text-muted">{t('xlsx.allIntro')}</p>
          {#if cfg.allStatus === 'idle'}
            <button class="mt-3 inline-flex items-center gap-2 rounded-control bg-accent px-4 py-2.5 text-sm font-semibold text-accentfg hover:opacity-90" onclick={() => readAllXlsx(entry)} data-testid="xlsx-read-all">
              {t('xlsx.readAll', { count: formatCount(probeSheets.length, getLocaleTag()) })}
            </button>
          {:else if cfg.allStatus === 'loading'}
            <div class="mt-4" data-testid="xlsx-import-progress">
              <div class="h-2 overflow-hidden rounded-full bg-surface3" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={cfg.progress && cfg.progress.total > 0 ? Math.round((cfg.progress.done / cfg.progress.total) * 100) : 0} aria-label={t('xlsx.reading')}>
                <div class="h-full bg-accent transition-[width] duration-200" style="width: {cfg.progress && cfg.progress.total > 0 ? Math.round((cfg.progress.done / cfg.progress.total) * 100) : 0}%"></div>
              </div>
              <p class="mt-2 flex items-center gap-2 text-sm text-muted">
                <Loader2 size={15} class="animate-spin" />
                {t('xlsx.readingSheet', { name: cfg.progress?.label ?? '', done: (cfg.progress?.done ?? 0) + 1, total: cfg.progress?.total ?? probeSheets.length })}
              </p>
            </div>
          {:else if cfg.allStatus === 'error'}
            <div class="mt-4 rounded-control border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
              <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} class="mt-0.5 shrink-0" /> {t('xlsx.workbookUnreadable')}</p>
              <p class="mt-1">{cfg.allError}</p>
            </div>
          {/if}
          {#if cfg.allStatus === 'done' && cfg.allResult}
            <div class="mt-4 space-y-3">
              {#if xlsxAllLarge}
                <div class="flex gap-2 rounded-control border border-warning/40 bg-warningsoft px-3 py-2.5 text-sm text-warning" role="status" data-testid="xlsx-large-warning">
                  <AlertTriangle size={15} class="mt-0.5 shrink-0" />
                  <p>{t('xlsx.largeWarning', { cells: formatCount(cfg.allResult.totalCells, getLocaleTag()) })}</p>
                </div>
              {/if}
              {#if xlsxAllFormulaCells > 0}
                <div class="flex gap-2 rounded-control border border-warning/40 bg-warningsoft px-3 py-2.5 text-sm text-warning" role="status">
                  <Info size={15} class="mt-0.5 shrink-0" />
                  <p>{t('xlsx.formulasFound', { count: formatCount(xlsxAllFormulaCells, getLocaleTag()) })}</p>
                </div>
              {/if}
              {#each cfg.allResult.failedSheets as e (e.name)}
                <div class="flex gap-2 rounded-control border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
                  <AlertTriangle size={15} class="mt-0.5 shrink-0" />
                  <p>{t('xlsx.sheetSkipped', { name: e.name, message: e.message })}</p>
                </div>
              {/each}
              <ul class="divide-y divide-line rounded-control border border-line" data-testid="xlsx-sheet-list">
                {#each cfg.allResult.sheets as sh (sh.name)}
                  <li class="flex items-center justify-between px-3 py-2 text-sm">
                    <span class="font-medium text-fg">{sh.name}</span>
                    <span class="text-xs text-muted">
                      {#if sh.labels.length === 0}
                        {sh.detection?.styledOnly ? t('smart.styledOnly', { name: sh.name }) : sh.detection ? t('smart.emptySheet', { name: sh.name }) : t('xlsx.empty')}
                      {:else}
                        {t('home.rows', { count: formatCount(sh.dataRows.length, getLocaleTag()) })}
                        · {t('home.columns', { count: formatCount(sh.labels.length, getLocaleTag()) })}
                        {#if sh.detection?.rangeLabel}· <span class="font-mono">{sh.detection.rangeLabel}</span>{/if}
                      {/if}
                    </span>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
      {/if}
    {/if}

    <!-- JSON panel -->
    {#if entry.format === 'json' && entry.json}
      {@const cfg = entry.json}
      {#if cfg.error}
        <div class="mt-4 rounded-panel border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
          <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
          <p class="mt-1">{cfg.error}</p>
        </div>
      {/if}
      <div class="mt-4 rounded-panel border border-line bg-surface p-4">
        <fieldset>
          <legend class="mb-2 font-medium text-fg">{t('jsonpreview.structure')}</legend>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('jsonpreview.structure')}>
            <label class="flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm {cfg.rootChoice === undefined ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
              <input type="radio" name="json-root-{activeIdx}" checked={cfg.rootChoice === undefined} onchange={() => (cfg.rootChoice = undefined)} class="accent-accent" data-testid="json-root-auto" />
              <span>{t('jsonpreview.auto')}</span>
            </label>
            {#each cfg.candidates as cand (cand)}
              <label class="flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm font-mono {cfg.rootChoice === cand ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
                <input type="radio" name="json-root-{activeIdx}" checked={cfg.rootChoice === cand} onchange={() => (cfg.rootChoice = cand)} class="accent-accent" data-testid="json-root-candidate" />
                <span>{cand === '' ? t('jsonpreview.root') : cand}</span>
              </label>
            {/each}
          </div>
        </fieldset>
        <div class="mt-4 flex flex-wrap items-end gap-4">
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('jsonpreview.separator')}</span>
            <input bind:value={cfg.separatorText} maxlength="1" class="w-14 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="json-separator-input" aria-label={t('jsonpreview.separator')} />
          </label>
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('jsonpreview.maxDepth')}</span>
            <input bind:value={cfg.maxDepth} type="number" min="0" max="64" class="w-20 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="json-depth-input" aria-label={t('jsonpreview.maxDepth')} />
          </label>
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('jsonpreview.arrayHandling')}</span>
            <select bind:value={cfg.arrayHandling} class="rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="json-array-select">
              <option value="json-string">{t('jsonpreview.arrayJsonString')}</option>
              <option value="expand-safe">{t('jsonpreview.arrayExpand')}</option>
              <option value="separate-sheet">{t('jsonpreview.arraySeparate')}</option>
            </select>
          </label>
          {#if cfg.loading}
            <span class="flex items-center gap-2 pb-2 text-sm text-muted" role="status"><Loader2 size={15} class="animate-spin" /> {t('jsonpreview.reading')}</span>
          {/if}
        </div>
      </div>
      {#if cfg.result && cfg.result.warnings.length > 0}
        <div class="mt-4 space-y-1 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
          {#each cfg.result.warnings as w (w)}<p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>{/each}
        </div>
      {/if}
      {#each cfg.result?.sheets ?? [] as sheet (sheet.name + sheet.labels.length)}
        <div class="mt-4 overflow-auto rounded-panel border border-line bg-surface">
          <table class="min-w-full border-collapse text-sm">
            <thead><tr class="bg-surface2"><th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>{#each sheet.labels as label, i (i)}<th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">{label}</th>{/each}</tr></thead>
            <tbody>
              {#each sheet.dataRows.slice(0, 8) as row, ri (ri)}
                <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}><td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>{#each row as cell, ci (ci)}<td class="max-w-56 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>{#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}</td>{/each}</tr>
              {/each}
            </tbody>
          </table>
          {#if sheet.labels.length === 0}<p class="px-4 py-6 text-center text-sm text-muted">{t('jsonpreview.emptyDataset')}</p>{/if}
        </div>
      {/each}
    {/if}

    <!-- XML panel -->
    {#if entry.format === 'xml' && entry.xml}
      {@const cfg = entry.xml}
      {#if cfg.error}
        <div class="mt-4 rounded-panel border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
          <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
          <p class="mt-1">{cfg.error}</p>
        </div>
      {/if}
      <div class="mt-4 rounded-panel border border-line bg-surface p-4">
        <fieldset>
          <legend class="mb-2 font-medium text-fg">{t('xmlpreview.recordElement')}</legend>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('xmlpreview.recordElement')}>
            <label class="flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm {cfg.recordChoice === undefined ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
              <input type="radio" name="xml-record-{activeIdx}" checked={cfg.recordChoice === undefined} onchange={() => (cfg.recordChoice = undefined)} class="accent-accent" data-testid="xml-record-auto" />
              <span>{t('jsonpreview.auto')}</span>
            </label>
            {#each cfg.candidates as cand (cand)}
              <label class="flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm font-mono {cfg.recordChoice === cand ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
                <input type="radio" name="xml-record-{activeIdx}" checked={cfg.recordChoice === cand} onchange={() => (cfg.recordChoice = cand)} class="accent-accent" data-testid="xml-record-candidate" />
                <span>{cand === '' ? t('jsonpreview.root') : cand}<span class="text-xs text-faint">×{formatCount(cfg.counts[cand] ?? 0, getLocaleTag())}</span></span>
              </label>
            {/each}
          </div>
        </fieldset>
        <div class="mt-4 flex flex-wrap items-end gap-4">
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('xmlpreview.attributePrefix')}</span>
            <input bind:value={cfg.attributePrefix} maxlength="8" class="w-20 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="xml-prefix-input" aria-label={t('xmlpreview.attributePrefix')} />
          </label>
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('jsonpreview.separator')}</span>
            <input bind:value={cfg.separatorText} maxlength="1" class="w-14 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="xml-separator-input" aria-label={t('jsonpreview.separator')} />
          </label>
          <label class="text-sm text-fg">
            <span class="mb-1 block font-medium">{t('jsonpreview.maxDepth')}</span>
            <input bind:value={cfg.maxDepth} type="number" min="0" max="64" class="w-20 rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="xml-depth-input" aria-label={t('jsonpreview.maxDepth')} />
          </label>
          {#if cfg.loading}
            <span class="flex items-center gap-2 pb-2 text-sm text-muted" role="status"><Loader2 size={15} class="animate-spin" /> {t('jsonpreview.reading')}</span>
          {/if}
        </div>
      </div>
      {#if cfg.result && cfg.result.warnings.length > 0}
        <div class="mt-4 space-y-1 rounded-panel border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
          {#each cfg.result.warnings as w (w)}<p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>{/each}
        </div>
      {/if}
      {#if cfg.result?.sheets[0]}
        {@const sheet = cfg.result.sheets[0]}
        <div class="mt-4 overflow-auto rounded-panel border border-line bg-surface">
          <table class="min-w-full border-collapse text-sm">
            <thead><tr class="bg-surface2"><th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>{#each sheet.labels as label, i (i)}<th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">{label}</th>{/each}</tr></thead>
            <tbody>
              {#each sheet.dataRows.slice(0, 8) as row, ri (ri)}
                <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}><td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>{#each row as cell, ci (ci)}<td class="max-w-56 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>{#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}</td>{/each}</tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/if}

    <!-- ODS panel -->
    {#if entry.format === 'ods' && entry.ods}
      {@const cfg = entry.ods}
      <div class="mt-4 rounded-panel border border-line bg-surface p-4">
        <p class="text-sm leading-relaxed text-muted">{t('xlsx.allIntro')}</p>
        {#if cfg.names.length > 0}
          <div class="mt-3 max-h-56 space-y-0.5 overflow-y-auto rounded-control border border-line p-2" data-testid="ods-sheet-picker">
            {#each cfg.names as name (name)}
              <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-fg hover:bg-surface2">
                <input type="checkbox" checked={cfg.selected.has(name)} onchange={(e) => toggleOdsSheet(entry, name, (e.currentTarget as HTMLInputElement).checked)} class="h-4 w-4 accent-accent" />
                <span class="font-medium">{name}</span>
              </label>
            {/each}
          </div>
        {/if}
        {#if cfg.status === 'idle' || cfg.status === 'loading'}
          <button class="mt-3 inline-flex items-center gap-2 rounded-control bg-accent px-4 py-2.5 text-sm font-semibold text-accentfg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40" onclick={() => readOds(entry)} disabled={cfg.names.length === 0 || cfg.selected.size === 0 || cfg.status === 'loading'} data-testid="ods-read-selected">
            {t('xlsx.readAll', { count: formatCount(cfg.selected.size, getLocaleTag()) })}
          </button>
        {/if}
        {#if cfg.status === 'loading'}
          <div class="mt-4" data-testid="ods-import-progress">
            <div class="h-2 overflow-hidden rounded-full bg-surface3" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={cfg.progress && cfg.progress.total > 0 ? Math.round((cfg.progress.done / cfg.progress.total) * 100) : 0} aria-label={t('xlsx.reading')}>
              <div class="h-full bg-accent transition-[width] duration-200" style="width: {cfg.progress && cfg.progress.total > 0 ? Math.round((cfg.progress.done / cfg.progress.total) * 100) : 0}%"></div>
            </div>
            <p class="mt-2 flex items-center gap-2 text-sm text-muted">
              <Loader2 size={15} class="animate-spin" />
              {t('xlsx.readingSheet', { name: cfg.progress?.label ?? '', done: (cfg.progress?.done ?? 0) + 1, total: cfg.progress?.total ?? cfg.selected.size })}
            </p>
          </div>
        {:else if cfg.status === 'error'}
          <div class="mt-4 rounded-control border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
            <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} class="mt-0.5 shrink-0" /> {t('xlsx.workbookUnreadable')}</p>
            <p class="mt-1">{cfg.error}</p>
          </div>
        {/if}
        {#if cfg.status === 'done' && cfg.result}
          <div class="mt-4 space-y-3">
            {#each cfg.result.warnings as w (w)}
              <p class="flex gap-2 text-sm text-warning" role="status"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>
            {/each}
            <ul class="divide-y divide-line rounded-control border border-line" data-testid="ods-sheet-list">
              {#each cfg.result.sheets as sh (sh.name)}
                <li class="flex items-center justify-between px-3 py-2 text-sm">
                  <span class="font-medium text-fg">{sh.name}</span>
                  <span class="text-xs text-muted">
                    {#if sh.labels.length === 0}
                      {sh.detection?.styledOnly ? t('smart.styledOnly', { name: sh.name }) : sh.detection ? t('smart.emptySheet', { name: sh.name }) : t('xlsx.empty')}
                    {:else}
                      {t('home.rows', { count: formatCount(sh.dataRows.length, getLocaleTag()) })}
                      · {t('home.columns', { count: formatCount(sh.labels.length, getLocaleTag()) })}
                      {#if sh.detection?.rangeLabel}· <span class="font-mono">{sh.detection.rangeLabel}</span>{/if}
                    {/if}
                  </span>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}
  {/if}

  <!-- Footer -->
  <div class="mt-6 flex items-center justify-between">
    <Button variant="secondary" onclick={onCancel} disabled={importing}>
      {t('common.back')}
    </Button>
    <Button variant="primary" disabled={!canConfirm} onclick={() => void confirmImport()} data-testid={confirmTestId}>
      {#if importing}<Loader2 size={16} class="animate-spin" />{t('wizard.importing')}{:else}{t('preview.openInEditor')} <ArrowRight size={16} />{/if}
    </Button>
  </div>
</div>
