<script lang="ts">
  import { ArrowDown, ArrowUp, Copy, Play, Plus, Save, SlidersHorizontal, Trash2, X } from 'lucide-svelte';
  import {
    applyTransform,
    applyTransformSequence,
    describeTransform,
    TRANSFORM_CATALOG,
    type TransformParamDef,
    type TransformStep,
  } from '../lib/transform';
  import type { CleaningProfile } from '../lib/profiles';
  import type { Dataset } from '../lib/types';
  import { formatCount } from '../lib/format';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    dataset: Dataset;
    profiles: CleaningProfile[];
    /** Pre-filled pipeline when opened from the data-quality panel (Phase E). */
    initialSteps?: TransformStep[] | undefined;
    onClose: () => void;
    onApplySteps: (steps: TransformStep[], title: string) => void;
    onSaveProfile: (name: string, steps: TransformStep[]) => void;
    onDeleteProfile: (id: string) => void;
    onRenameProfile: (id: string, name: string) => void;
    onDuplicateProfile: (id: string) => void;
    /** Fase 2: gerenderd binnen de tabbed inspector — geen eigen aside/header; de inspector levert landmark + sluitknop. */
    embedded?: boolean;
  }
  let { dataset, profiles, initialSteps = [], onClose, onApplySteps, onSaveProfile, onDeleteProfile, onRenameProfile, onDuplicateProfile, embedded = false }: Props = $props();

  const GROUPS = ['Text', 'Columns', 'Numbers', 'Dates', 'Cleaning'] as const;

  let draftKind = $state<string>('upperCase');
  let draftParams = $state<Record<string, string | number | boolean | string[]>>({});
  let pipeline = $state<TransformStep[]>(initialSteps);
  let profileName = $state('');
  let editingProfileId = $state<string | null>(null);
  let editProfileName = $state('');

  const entry = $derived(TRANSFORM_CATALOG.find((e) => e.kind === draftKind) ?? TRANSFORM_CATALOG[0]!);
  const firstColId = $derived(dataset.columns[0]?.id ?? '');

  function resetDraft() {
    const params: Record<string, string | number | boolean | string[]> = {};
    for (const p of entry.params) {
      if (p.type === 'column') params[p.key] = firstColId;
      else if (p.type === 'columns') params[p.key] = dataset.columns[0] ? [dataset.columns[0].id] : [];
      else if (p.type === 'boolean') params[p.key] = false;
      else if (p.type === 'number') params[p.key] = typeof p.default === 'number' ? p.default : 0;
      else if (p.type === 'select') params[p.key] = String(p.default ?? p.options?.[0]?.value ?? '');
      else params[p.key] = String(p.default ?? '');
    }
    draftParams = params;
  }

  $effect(() => {
    if (draftKind) resetDraft();
  });

  function buildStep(): TransformStep | null {
    const p = draftParams;
    const col = () => String(p.columnId ?? '');
    switch (draftKind) {
      case 'upperCase': return { kind: 'upperCase', columnId: col() };
      case 'lowerCase': return { kind: 'lowerCase', columnId: col() };
      case 'replaceText': return { kind: 'replaceText', columnId: col(), find: String(p.find ?? ''), replace: String(p.replace ?? ''), caseSensitive: p.caseSensitive === true };
      case 'stripPrefix': return { kind: 'stripPrefix', columnId: col(), text: String(p.text ?? '') };
      case 'stripSuffix': return { kind: 'stripSuffix', columnId: col(), text: String(p.text ?? '') };
      case 'extractBefore': return { kind: 'extractBefore', columnId: col(), delimiter: String(p.delimiter ?? '') };
      case 'extractAfter': return { kind: 'extractAfter', columnId: col(), delimiter: String(p.delimiter ?? '') };
      case 'splitColumn': return { kind: 'splitColumn', columnId: col(), delimiter: String(p.delimiter ?? ''), into: Math.max(2, Number(p.into ?? 2)) };
      case 'mergeColumns': return { kind: 'mergeColumns', columnIds: Array.isArray(p.columnIds) ? p.columnIds : [], separator: String(p.separator ?? ' '), newLabel: String(p.newLabel ?? 'Combined') };
      case 'renameColumn': return { kind: 'renameColumn', columnId: col(), label: String(p.label ?? '') };
      case 'moveColumn': return { kind: 'moveColumn', columnId: col(), toIndex: Math.max(0, Number(p.toIndex ?? 1) - 1) };
      case 'changeType': return { kind: 'changeType', columnId: col(), to: String(p.to ?? 'text') as never };
      case 'roundNumber': return { kind: 'roundNumber', columnId: col(), decimals: Number(p.decimals ?? 0) };
      case 'setDecimalPrecision': return { kind: 'setDecimalPrecision', columnId: col(), decimals: Number(p.decimals ?? 2) };
      case 'removeThousands': return { kind: 'removeThousands', columnId: col() };
      case 'convertDecimalSeparator': return { kind: 'convertDecimalSeparator', columnId: col(), to: (p.to === ',' ? ',' : '.') as ',' | '.' };
      case 'convertPercent': return { kind: 'convertPercent', columnId: col(), mode: p.mode === 'toFraction' ? 'toFraction' : 'toPercent' };
      case 'dateReformat': return { kind: 'dateReformat', columnId: col(), format: String(p.format ?? '') };
      case 'normalizeDates': return { kind: 'normalizeDates', columnId: col() };
      case 'extractDatePart': return { kind: 'extractDatePart', columnId: col(), part: (String(p.part ?? 'year') as 'year' | 'month' | 'day') };
      case 'trimWhitespace': return { kind: 'trimWhitespace' };
      case 'normalizeWhitespace': return { kind: 'normalizeWhitespace' };
      case 'removeEmptyRows': return { kind: 'removeEmptyRows' };
      case 'removeDuplicates': return { kind: 'removeDuplicates' };
      case 'removeEmptyColumns': return { kind: 'removeEmptyColumns' };
      case 'normalizeColumnNames': return { kind: 'normalizeColumnNames' };
      default: return null;
    }
  }

  const draftStep = $derived(buildStep());
  const draftPreview = $derived(draftStep ? applyTransform(dataset, draftStep, getLocale()) : null);

  function changedSamples(before: Dataset, after: Dataset, limit = 5): { row: number; parts: string[] }[] {
    const out: { row: number; parts: string[] }[] = [];
    const rows = Math.min(before.rows.length, after.rows.length);
    for (let i = 0; i < rows && out.length < limit; i++) {
      const b = before.rows[i]!;
      const a = after.rows[i]!;
      if (b === a) continue;
      const parts: string[] = [];
      const width = Math.max(b.length, a.length);
      for (let c = 0; c < width && parts.length < 2; c++) {
        if ((b[c] ?? '') !== (a[c] ?? '')) {
          const label = after.columns[c]?.label ?? before.columns[c]?.label ?? `Column ${c + 1}`;
          parts.push(`${label}: “${b[c] ?? ''}” → “${a[c] ?? ''}”`);
        }
      }
      if (parts.length) out.push({ row: i + 1, parts });
    }
    return out;
  }

  const combined = $derived(applyTransformSequence(dataset, pipeline, getLocale()));
  const combinedSamples = $derived(changedSamples(dataset, combined.dataset));
  const combinedErrors = $derived(combined.results.filter((r) => r.error));

  function addStep() {
    if (!draftStep || draftPreview?.error) return;
    pipeline = [...pipeline, draftStep];
  }

  function moveStep(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= pipeline.length) return;
    const next = [...pipeline];
    const [moved] = next.splice(i, 1);
    next.splice(j, 0, moved!);
    pipeline = next;
  }

  function focusAndSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function paramInput(p: TransformParamDef) {
    return {
      value: String(draftParams[p.key] ?? ''),
      set(v: string) {
        draftParams = { ...draftParams, [p.key]: v };
      },
    };
  }
</script>

<svelte:element
  this={embedded ? 'div' : 'aside'}
  class={embedded
    ? 'flex min-h-0 flex-1 flex-col'
    : 'absolute top-0 right-0 z-40 flex h-full w-96 max-w-[94vw] flex-col border-l border-line bg-surface shadow-overlay'}
  aria-label={embedded ? undefined : t('panel.title')}
>
  {#if !embedded}
    <div class="flex items-center justify-between border-b border-line px-4 py-3">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-fg">
        <SlidersHorizontal size={16} class="text-accent" /> {t('panel.title')}
      </h2>
      <button class="rounded-control p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('panel.closeAria')}>
        <X size={16} />
      </button>
    </div>
  {/if}

  <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
    <!-- Builder -->
    <section>
      <h3 class="text-xs font-semibold tracking-wide text-faint uppercase">{t('panel.addStepHeading')}</h3>
      <select
        bind:value={draftKind}
        class="mt-2 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg"
        aria-label={t('panel.transformationAria')}
        data-testid="transform-kind"
      >
        {#each GROUPS as group (group)}
          <optgroup label={group}>
            {#each TRANSFORM_CATALOG.filter((e) => e.group === group) as e (e.kind)}
              <option value={e.kind}>{t(e.labelKey)}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
      <p class="mt-1 text-xs text-muted">{t(entry.descriptionKey)}</p>

      <div class="mt-3 space-y-2.5">
        {#each entry.params as p (p.key)}
          {#if p.type === 'column'}
            <label class="block text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t(p.labelKey)}</span>
              <select
                value={String(draftParams[p.key] ?? '')}
                onchange={(e) => paramInput(p).set((e.currentTarget as HTMLSelectElement).value)}
                class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                data-testid="transform-param-column"
              >
                {#each dataset.columns as c (c.id)}
                  <option value={c.id}>{c.label}</option>
                {/each}
              </select>
            </label>
          {:else if p.type === 'columns'}
            <div class="text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t(p.labelKey)}</span>
              <div class="flex flex-wrap gap-1.5">
                {#each dataset.columns as c (c.id)}
                  {@const arr = Array.isArray(draftParams[p.key]) ? (draftParams[p.key] as string[]) : []}
                  <label class="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-fg">
                    <input
                      type="checkbox"
                      checked={arr.includes(c.id)}
                      onchange={(e) => {
                        const on = (e.currentTarget as HTMLInputElement).checked;
                        draftParams = { ...draftParams, [p.key]: on ? [...arr, c.id] : arr.filter((x) => x !== c.id) };
                      }}
                      class="h-3.5 w-3.5 accent-accent"
                    />
                    {c.label}
                  </label>
                {/each}
              </div>
            </div>
          {:else if p.type === 'select'}
            <label class="block text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t(p.labelKey)}</span>
              <select
                value={String(draftParams[p.key] ?? '')}
                onchange={(e) => paramInput(p).set((e.currentTarget as HTMLSelectElement).value)}
                class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              >
                {#each p.options ?? [] as o (o.value)}
                  <option value={o.value}>{o.label}</option>
                {/each}
              </select>
            </label>
          {:else if p.type === 'boolean'}
            <label class="flex cursor-pointer items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={draftParams[p.key] === true}
                onchange={(e) => (draftParams = { ...draftParams, [p.key]: (e.currentTarget as HTMLInputElement).checked })}
                class="h-4 w-4 accent-accent"
              />
              {t(p.labelKey)}
            </label>
          {:else}
            <label class="block text-sm">
              <span class="mb-1 block text-xs font-medium text-muted">{t(p.labelKey)}</span>
              <input
                type={p.type === 'number' ? 'number' : 'text'}
                value={String(draftParams[p.key] ?? '')}
                placeholder={p.placeholder ?? ''}
                oninput={(e) => paramInput(p).set((e.currentTarget as HTMLInputElement).value)}
                class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                data-testid="transform-param-input"
              />
            </label>
          {/if}
        {/each}
      </div>

      <div class="mt-3 rounded-control bg-surface2 p-3 text-xs" data-testid="transform-preview">
        {#if draftPreview?.error}
          <p class="text-danger">{draftPreview.error}</p>
        {:else if draftPreview}
          <p class="font-medium text-fg">
            {t('panel.changes', { count: draftPreview.affected })}
          </p>
          {#each changedSamples(dataset, draftPreview.dataset, 4) as s (s.row)}
            <p class="mt-1 text-muted">Row {s.row}: {s.parts.join(' · ')}</p>
          {/each}
          {#if draftPreview.affected === 0}
            <p class="text-muted">{t('panel.noChanges')}</p>
          {/if}
        {/if}
      </div>

      <button
        class="mt-3 inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-2 text-sm font-medium text-accentfg hover:opacity-90 disabled:opacity-40"
        disabled={!draftStep || !!draftPreview?.error}
        onclick={addStep}
        data-testid="transform-add-step"
      >
        <Plus size={15} /> {t('panel.addStep')}
      </button>
    </section>

    <!-- Pipeline -->
    <section>
      <h3 class="text-xs font-semibold tracking-wide text-faint uppercase">{t('panel.stepsToApply')}</h3>
      {#if pipeline.length === 0}
        <p class="mt-2 text-sm text-muted">{t('panel.noSteps')}</p>
      {:else}
        <ol class="mt-2 space-y-1.5">
          {#each pipeline as step, i (i)}
            <li class="flex items-center gap-1.5 rounded-control border border-line bg-surface2 px-2.5 py-2">
              <span class="flex-1 text-sm text-fg">{i + 1}. {describeTransform(step, dataset, getLocale())}</span>
              <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg disabled:opacity-30" disabled={i === 0} onclick={() => moveStep(i, -1)} aria-label={t('panel.moveUpAria')}><ArrowUp size={13} /></button>
              <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg disabled:opacity-30" disabled={i === pipeline.length - 1} onclick={() => moveStep(i, 1)} aria-label={t('panel.moveDownAria')}><ArrowDown size={13} /></button>
              <button class="rounded p-1 text-muted hover:bg-dangersoft hover:text-danger" onclick={() => (pipeline = pipeline.filter((_, j) => j !== i))} aria-label={t('panel.removeStepAria')}><X size={13} /></button>
            </li>
          {/each}
        </ol>
      {/if}

      {#if combinedErrors.length > 0}
        <div class="mt-2 rounded-control border border-danger/40 bg-dangersoft px-3 py-2 text-xs text-danger" data-testid="transform-errors">
          {#each combinedErrors as r, i (i)}
            <p>{t('panel.stepSkipped', { n: pipeline.indexOf(r.step) + 1, error: r.error ?? '' })}</p>
          {/each}
        </div>
      {:else if pipeline.length > 0}
        <div class="mt-2 rounded-control bg-surface2 p-3 text-xs" data-testid="transform-combined-preview">
          <p class="font-medium text-fg">
            {t('panel.combinedPreview', { changes: t('panel.changes', { count: combined.results.reduce((s, r) => s + r.affected, 0) }), steps: formatCount(pipeline.length, getLocaleTag()) })}
          </p>
          {#each combinedSamples as s (s.row)}
            <p class="mt-1 text-muted">Row {s.row}: {s.parts.join(' · ')}</p>
          {/each}
        </div>
      {/if}
    </section>

    <!-- Profiles -->
    <section>
      <h3 class="text-xs font-semibold tracking-wide text-faint uppercase">{t('panel.savedProfiles')}</h3>
      <div class="mt-2 flex gap-1.5">
        <input
          bind:value={profileName}
          placeholder={t('panel.profileNamePh')}
          class="min-w-0 flex-1 rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg"
          aria-label={t('panel.profileNamePh')}
          data-testid="transform-profile-name"
        />
        <button
          class="inline-flex shrink-0 items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-2 text-sm font-medium text-fg hover:bg-surface2 disabled:opacity-40"
          disabled={pipeline.length === 0}
          onclick={() => {
            onSaveProfile(profileName, pipeline);
            profileName = '';
          }}
          data-testid="transform-save-profile"
        >
          <Save size={14} /> {t('panel.saveProfile')}
        </button>
      </div>
      {#if profiles.length > 0}
        <div class="mt-2 space-y-1.5">
          {#each profiles as p (p.id)}
            <div class="rounded-control border border-line bg-surface2 px-2.5 py-2">
              <div class="flex items-center gap-1.5">
                {#if editingProfileId === p.id}
                  <input
                    class="min-w-0 flex-1 rounded-control border border-accent bg-surface px-2 py-1 text-sm font-medium text-fg outline-none"
                    use:focusAndSelect
                    bind:value={editProfileName}
                    onblur={() => {
                      const n = editProfileName.trim();
                      editingProfileId = null;
                      if (n) onRenameProfile(p.id, n);
                    }}
                    onkeydown={(e) => {
                      if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                      if (e.key === 'Escape') editingProfileId = null;
                    }}
                    aria-label={t('panel.renameAria')}
                  />
                {:else}
                  <button class="min-w-0 flex-1 truncate text-left text-sm font-medium text-fg hover:text-accent" onclick={() => { editingProfileId = p.id; editProfileName = p.name; }} title={t('panel.renameClick')}>
                    {p.name}
                  </button>
                {/if}
                <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg" onclick={() => (pipeline = p.steps.map((s) => ({ ...s })))} aria-label={t('panel.loadStepsAria', { name: p.name })} title={t('panel.loadStepsTitle')}>
                  <Play size={13} />
                </button>
                <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg" onclick={() => onDuplicateProfile(p.id)} aria-label={t('panel.duplicateAria', { name: p.name })} title={t('profiles.duplicateTitle')}>
                  <Copy size={13} />
                </button>
                <button class="rounded p-1 text-muted hover:bg-dangersoft hover:text-danger" onclick={() => onDeleteProfile(p.id)} aria-label={t('panel.deleteAria', { name: p.name })} title={t('profiles.deleteTitle')}>
                  <Trash2 size={13} />
                </button>
              </div>
              <p class="mt-0.5 truncate text-[11px] text-muted">{p.steps.map((s) => describeTransform(s, undefined, getLocale())).join(' → ')}</p>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <div class="flex shrink-0 items-center justify-between border-t border-line px-4 py-3">
    <button class="rounded-control border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2" onclick={onClose}>
      {t('common.close')}
    </button>
    <button
      class="inline-flex items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-sm font-semibold text-accentfg hover:opacity-90 disabled:opacity-40"
      disabled={pipeline.length === 0 || combinedErrors.length === pipeline.length}
      onclick={() => onApplySteps(pipeline, 'Transformations')}
      data-testid="transform-apply-all"
    >
      <Play size={14} /> {t('panel.applySteps', { count: pipeline.length })}
    </button>
  </div>
</svelte:element>
