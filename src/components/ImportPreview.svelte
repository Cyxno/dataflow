<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info, Copy, Save, Trash2 } from 'lucide-svelte';
  import { guessHasHeader, parseCsvText, splitHeader } from '../lib/csv';
  import { formatCount } from '../lib/format';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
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
  import Dialog from './Dialog.svelte';

  interface Props {
    fileName: string;
    text: string;
    bytes?: ArrayBuffer;
    /** Delimited format of the dropped file (0.5.0 Fase 2); TSV fixes the starting delimiter to Tab. */
    format?: 'csv' | 'tsv';
    onOpen: (payload: { labels: string[]; dataRows: string[][] }) => void;
    onBack: () => void;
  }
  let { fileName, text, bytes, format = 'csv', onOpen, onBack }: Props = $props();

  const initial = parseCsvText(text, { locale: getLocale() });
  let delimiterChoice = $state(format === 'tsv' ? '\t' : initial.delimiter);
  let customChar = $state('');
  let hasHeader = $state(guessHasHeader(initial.rows));

  /* ---- import profiles (Phase F) ---- */
  let profiles = $state<ImportProfile[]>(loadImportProfiles());
  let selectedProfileId = $state('');
  let profileNameDraft = $state('');
  let decimalSep = $state<DecimalSeparator>('auto');
  let thousandsSep = $state<ThousandsSeparator>('auto');
  let dateFormat = $state('');
  let encoding = $state('utf-8');
  let profileFeedback = $state<string | null>(null);
  let confirmDeleteProfile = $state(false);

  const effectiveText = $derived(bytes ? decodeCsvBytes(bytes, encoding) : text);
  const effectiveDelimiter = $derived(
    delimiterChoice === '__custom__'
      ? customChar.length === 1
        ? customChar
        : initial.delimiter
      : delimiterChoice,
  );
  const customInvalid = $derived(delimiterChoice === '__custom__' && customChar.length !== 1);

  const parsed = $derived(parseCsvText(effectiveText, { delimiter: effectiveDelimiter, locale: getLocale() }));
  const split = $derived(splitHeader(parsed.rows, hasHeader));
  const labels = $derived(split.labels);
  const effectiveSettings: ImportProfileSettings = $derived({
    format,
    delimiter: effectiveDelimiter,
    hasHeader,
    encoding,
    decimalSeparator: decimalSep,
    thousandsSeparator: thousandsSep,
    dateFormat,
  });
  const dataRows = $derived(applyImportProfileRows(split.dataRows, effectiveSettings));

  const activeProfile = $derived(profiles.find((p) => p.id === selectedProfileId) ?? null);
  const profileModified = $derived.by(() => {
    const p = activeProfile;
    if (!p) return false;
    return (
      (p.format !== undefined && p.format !== format) ||
      (p.delimiter !== 'auto' && p.delimiter !== effectiveDelimiter) ||
      (p.hasHeader !== null && p.hasHeader !== hasHeader) ||
      p.encoding !== encoding ||
      p.decimalSeparator !== decimalSep ||
      p.thousandsSeparator !== thousandsSep ||
      p.dateFormat !== dateFormat
    );
  });

  function selectProfile(id: string) {
    selectedProfileId = id;
    profileFeedback = null;
    if (!id) {
      // back to automatic detection (TSV files restart from Tab)
      delimiterChoice = format === 'tsv' ? '\t' : initial.delimiter;
      customChar = '';
      hasHeader = guessHasHeader(initial.rows);
      decimalSep = 'auto';
      thousandsSep = 'auto';
      dateFormat = '';
      encoding = 'utf-8';
      profileNameDraft = '';
      return;
    }
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    if (p.delimiter === 'auto') {
      delimiterChoice = parseCsvText(effectiveText, { locale: getLocale() }).delimiter;
    } else if ([',', ';', '\t', '|'].includes(p.delimiter)) {
      delimiterChoice = p.delimiter;
    } else {
      delimiterChoice = '__custom__';
      customChar = p.delimiter;
    }
    hasHeader = p.hasHeader ?? guessHasHeader(parsed.rows);
    decimalSep = p.decimalSeparator;
    thousandsSep = p.thousandsSeparator;
    dateFormat = p.dateFormat;
    encoding = p.encoding;
    profileNameDraft = p.name;
  }

  function saveCurrentAsProfile() {
    const name = profileNameDraft.trim();
    if (!name) {
      profileFeedback = t('importprof.nameRequired');
      return;
    }
    const profile = createImportProfile(name, {
      format,
      delimiter: effectiveDelimiter,
      hasHeader,
      encoding,
      decimalSeparator: decimalSep,
      thousandsSeparator: thousandsSep,
      dateFormat,
    });
    profiles = addImportProfile(profiles, profile);
    selectedProfileId = profile.id;
    profileFeedback = t('importprof.saved');
  }

  function commitRename() {
    if (!activeProfile) return;
    profiles = renameImportProfile(profiles, activeProfile.id, profileNameDraft);
  }

  function duplicateActive() {
    if (!activeProfile) return;
    const before = new Set(profiles.map((p) => p.id));
    profiles = duplicateImportProfile(profiles, activeProfile.id);
    const copy = profiles.find((p) => !before.has(p.id));
    if (copy) {
      selectedProfileId = copy.id;
      profileNameDraft = copy.name;
    }
  }
  const previewRows = $derived(dataRows.slice(0, 8));
  const colCount = $derived(labels.length);
  const hasErrors = $derived(parsed.errors.length > 0);
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('preview.checkFile')}</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span> {t('preview.detectedRest', { rows: formatCount(dataRows.length, getLocaleTag()), cols: formatCount(colCount, getLocaleTag()) })}
    </p>
  </div>

  {#if parsed.errors.length > 0}
    <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
      <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
      {#each parsed.errors as e}<p class="mt-1">{e}</p>{/each}
    </div>
  {/if}
  {#if parsed.warnings.length > 0}
    <div class="mt-4 rounded-xl border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
      {#each parsed.warnings as w}<p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>{/each}
    </div>
  {/if}

  <!-- Options -->
  <div class="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <label class="text-sm">
      <span class="mb-1 block font-medium text-fg">{t('preview.separator')}</span>
      <select
        bind:value={delimiterChoice}
        class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
        data-testid="delimiter-select"
      >
        <option value=",">{t('delim.comma')}</option>
        <option value=";">{t('delim.semicolon')}</option>
        <option value={'\t'}>{t('delim.tab')}</option>
        <option value="|">{t('delim.pipe')}</option>
        <option value="__custom__">{t('importprof.custom')}</option>
      </select>
    </label>
    {#if delimiterChoice === '__custom__'}
      <label class="text-sm">
        <span class="mb-1 block font-medium text-fg">{t('preview.separator')}</span>
        <input
          bind:value={customChar}
          maxlength="1"
          class="w-14 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="custom-delimiter-input"
          aria-label={t('preview.separator')}
        />
      </label>
    {/if}
    <label class="flex cursor-pointer items-center gap-2 pb-2 text-sm text-fg">
      <input type="checkbox" bind:checked={hasHeader} class="h-4 w-4 accent-accent" />
      {t('preview.hasHeader')}
    </label>
  </div>
  {#if customInvalid}
    <p class="mt-2 text-sm text-warning" role="status">{t('importprof.invalidDelimiter')}</p>
  {/if}

  <!-- Import profile -->
  <div class="mt-4 rounded-xl border border-line bg-surface p-4 shadow-pop" data-testid="import-profile-box">
    <div class="flex flex-wrap items-end gap-3">
      <label class="text-sm">
        <span class="mb-1 block font-medium text-fg">{t('importprof.title')}</span>
        <select
          value={selectedProfileId}
          onchange={(e) => selectProfile((e.currentTarget as HTMLSelectElement).value)}
          class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="import-profile-select"
        >
          <option value="">{t('importprof.auto')}</option>
          {#each profiles as p (p.id)}
            <option value={p.id}>{p.name}</option>
          {/each}
        </select>
      </label>
      {#if activeProfile}
        <label class="text-sm">
          <span class="mb-1 block font-medium text-fg">{t('importprof.namePh')}</span>
          <input
            bind:value={profileNameDraft}
            onblur={commitRename}
            onkeydown={(e) => e.key === 'Enter' && commitRename()}
            class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
            data-testid="import-profile-name"
          />
        </label>
        <button class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2" onclick={duplicateActive} data-testid="import-profile-duplicate">
          <Copy size={14} /> {t('importprof.duplicate')}
        </button>
        <button class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-danger hover:bg-dangersoft" onclick={() => (confirmDeleteProfile = true)} data-testid="import-profile-delete">
          <Trash2 size={14} /> {t('importprof.delete')}
        </button>
        {#if profileModified}
          <span class="rounded-full bg-warningsoft px-2 py-0.5 text-xs font-medium text-warning">{t('importprof.modified')}</span>
        {/if}
      {:else}
        <label class="text-sm">
          <span class="mb-1 block font-medium text-fg">{t('importprof.namePh')}</span>
          <input
            bind:value={profileNameDraft}
            placeholder={t('importprof.namePh')}
            class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
            data-testid="import-profile-name"
          />
        </label>
        <button class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accentfg hover:opacity-90" onclick={saveCurrentAsProfile} data-testid="import-profile-save">
          <Save size={14} /> {t('importprof.saveAs')}
        </button>
      {/if}
    </div>
    <div class="mt-3 flex flex-wrap items-end gap-3">
      <label class="text-sm">
        <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.decimal')}</span>
        <select bind:value={decimalSep} class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-decimal-select">
          <option value="auto">{t('importprof.dateAuto')}</option>
          <option value=",">,</option>
          <option value=".">.</option>
        </select>
      </label>
      <label class="text-sm">
        <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.thousands')}</span>
        <select bind:value={thousandsSep} class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-thousands-select">
          <option value="auto">{t('importprof.dateAuto')}</option>
          <option value=".">.</option>
          <option value=",">,</option>
          <option value=" "> </option>
          <option value="">{t('importprof.thousandsNone')}</option>
        </select>
      </label>
      <label class="text-sm">
        <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.dateFormat')}</span>
        <input
          bind:value={dateFormat}
          placeholder={t('importprof.dateAuto')}
          class="w-36 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="import-date-format-input"
        />
      </label>
      <label class="text-sm">
        <span class="mb-1 block text-xs font-medium text-muted">{t('importprof.encoding')}</span>
        <select bind:value={encoding} class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="import-encoding-select">
          {#each SUPPORTED_ENCODINGS as enc (enc)}
            <option value={enc}>{enc}</option>
          {/each}
        </select>
      </label>
    </div>
    {#if profileFeedback}
      <p class="mt-2 text-sm {profileFeedback === t('importprof.saved') ? 'text-success' : 'text-warning'}" role="status">{profileFeedback}</p>
    {/if}
  </div>

  <Dialog
    open={confirmDeleteProfile}
    title={t('importprof.deleteTitle')}
    confirmLabel={t('importprof.delete')}
    danger
    onConfirm={() => {
      if (activeProfile) {
        profiles = removeImportProfile(profiles, activeProfile.id);
        selectProfile('');
      }
      confirmDeleteProfile = false;
    }}
    onCancel={() => (confirmDeleteProfile = false)}
  >
    <p class="text-sm text-muted">{activeProfile ? t('importprof.deleteMsg', { name: activeProfile.name }) : ''}</p>
  </Dialog>

  <!-- Preview table -->
  <div class="mt-4 overflow-auto rounded-xl border border-line bg-surface shadow-pop">
    <table class="min-w-full border-collapse text-sm">
      <thead>
        <tr class="bg-surface2">
          <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
          {#each labels as label, i (i)}
            <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">
              {hasHeader ? label : t('preview.columnN', { n: i + 1 })}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each previewRows as row, ri (ri)}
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
    {#if dataRows.length > previewRows.length}
      <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: previewRows.length, total: formatCount(dataRows.length, getLocaleTag()) })}</p>
    {/if}
  </div>

  <div class="mt-6 flex items-center justify-between">
    <button
      class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2"
      onclick={onBack}
    >
      {t('common.back')}
    </button>
    <button
      class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={hasErrors}
      onclick={() => onOpen({ labels, dataRows })}
      data-testid="open-editor"
    >
      {t('preview.openInEditor')} <ArrowRight size={16} />
    </button>
  </div>
</div>
