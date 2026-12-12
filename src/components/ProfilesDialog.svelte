<script lang="ts">
  import { Play, Plus, Trash2, X } from 'lucide-svelte';
  import {
    ALL_CLEAN_OPS,
    CLEAN_OP_LABELS,
    type CleanOpKind,
    type CleaningProfile,
  } from '../lib/profiles';

  interface Props {
    open: boolean;
    profiles: CleaningProfile[];
    onClose: () => void;
    onApply: (profile: CleaningProfile) => void;
    onDelete: (id: string) => void;
    onSave: (name: string, ops: CleanOpKind[]) => void;
  }
  let { open, profiles, onClose, onApply, onDelete, onSave }: Props = $props();

  let name = $state('');
  let selected = $state<CleanOpKind[]>([]);

  function toggle(op: CleanOpKind) {
    selected = selected.includes(op) ? selected.filter((o) => o !== op) : [...selected, op];
  }

  function save() {
    if (selected.length === 0) return;
    onSave(name, selected);
    name = '';
    selected = [];
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  >
    <div class="w-full max-w-lg rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label="Cleaning profiles">
      <div class="flex items-center justify-between px-5 pt-4 pb-1">
        <h2 class="text-base font-semibold text-fg">Cleaning profiles</h2>
        <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label="Close">
          <X size={17} />
        </button>
      </div>

      <div class="space-y-5 px-5 py-3 text-sm">
        <p class="text-muted">
          A profile saves a sequence of clean-up steps so you can re-run your usual tidy-up in one click.
          Steps run in the order you select them, and you can always undo afterwards.
        </p>

        {#if profiles.length > 0}
          <div>
            <h3 class="mb-2 text-xs font-semibold tracking-wide text-faint uppercase">Saved profiles</h3>
            <div class="space-y-1.5">
              {#each profiles as p (p.id)}
                <div class="flex items-center gap-2 rounded-lg border border-line bg-surface2 px-3 py-2">
                  <div class="min-w-0 flex-1">
                    <p class="truncate font-medium text-fg">{p.name}</p>
                    <p class="truncate text-xs text-muted">{p.ops.map((o) => CLEAN_OP_LABELS[o]).join(' → ')}</p>
                  </div>
                  <button
                    class="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-accentfg hover:opacity-90"
                    onclick={() => onApply(p)}
                  >
                    <Play size={12} /> Apply
                  </button>
                  <button class="rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onDelete(p.id)} aria-label={`Delete profile ${p.name}`}>
                    <Trash2 size={14} />
                  </button>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        <div>
          <h3 class="mb-2 text-xs font-semibold tracking-wide text-faint uppercase">New profile</h3>
          <input
            bind:value={name}
            placeholder="Profile name (e.g. Weekly tidy-up)"
            class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg"
            data-testid="profile-name"
          />
          <p class="mt-3 mb-1.5 text-xs text-muted">Tap steps in the order they should run:</p>
          <div class="flex flex-wrap gap-1.5">
            {#each ALL_CLEAN_OPS as op (op)}
              {@const idx = selected.indexOf(op)}
              <button
                class="rounded-full border px-3 py-1.5 text-sm {idx >= 0
                  ? 'border-accent bg-accentsoft font-medium text-fg'
                  : 'border-line bg-surface text-muted hover:text-fg'}"
                onclick={() => toggle(op)}
                aria-pressed={idx >= 0}
              >
                {#if idx >= 0}<span class="mr-1 font-bold text-accent">{idx + 1}.</span>{/if}{CLEAN_OP_LABELS[op]}
              </button>
            {/each}
          </div>
          <button
            class="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg hover:opacity-90 disabled:opacity-40"
            disabled={selected.length === 0}
            onclick={save}
            data-testid="profile-save"
          >
            <Plus size={15} /> Save profile
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
