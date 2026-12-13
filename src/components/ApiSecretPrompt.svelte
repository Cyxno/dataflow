<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import type { ApiConnection } from '../lib/api/connections.js';
  import type { ApiRecipeSecrets } from '../lib/api/recipe-fetch.js';

  interface Props {
    connection: ApiConnection;
    onSubmit: (secrets: ApiRecipeSecrets) => void;
    onCancel: () => void;
  }
  let { connection, onSubmit, onCancel }: Props = $props();

  let headingEl = $state<HTMLHeadingElement | null>(null);
  $effect(() => {
    void tick().then(() => headingEl?.focus());
  });

  // Session-only secret fields (ADR-0004): cleared on submit/cancel/unmount.
  let token = $state('');
  let apiKeyValue = $state('');
  let basicPass = $state('');
  let headerSecretValues = $state<Record<string, string>>({});

  function clearSecrets(): void {
    token = '';
    apiKeyValue = '';
    basicPass = '';
    headerSecretValues = {};
  }
  onDestroy(clearSecrets);

  const secretHeaders = $derived(connection.headers.filter((h) => h.kind === 'secret'));

  function submit(): void {
    const authSecret =
      connection.auth.kind === 'bearer'
        ? token
        : connection.auth.kind === 'api-key'
          ? apiKeyValue
          : connection.auth.kind === 'basic'
            ? basicPass
            : undefined;
    const secrets: ApiRecipeSecrets = { headerSecrets: { ...headerSecretValues } };
    if (authSecret !== undefined) secrets.authSecret = authSecret;
    clearSecrets();
    onSubmit(secrets);
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') onCancel();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4" role="presentation">
  <div
    class="animate-pop-in w-full max-w-md rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5"
    role="dialog"
    aria-modal="true"
    aria-labelledby="api-secret-prompt-title"
    data-testid="api-secret-prompt"
  >
    <h2 id="api-secret-prompt-title" bind:this={headingEl} tabindex="-1" class="text-lg font-bold text-fg outline-none">
      {t('api.secretPromptTitle')}
    </h2>
    <p class="mt-1 font-mono text-xs text-faint">{connection.method} {connection.url}</p>

    {#if connection.auth.kind === 'bearer'}
      <label class="mt-4 block">
        <span class="mb-1 block text-sm font-medium text-fg">{t('api.tokenLabel')}</span>
        <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={token} data-testid="secret-token" />
      </label>
    {:else if connection.auth.kind === 'api-key'}
      <label class="mt-4 block">
        <span class="mb-1 block text-sm font-medium text-fg">{t('api.apiKeyValueLabel')}</span>
        <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={apiKeyValue} data-testid="secret-apikey" />
      </label>
    {:else if connection.auth.kind === 'basic'}
      <p class="mt-4 text-sm text-muted">{connection.auth.username}</p>
      <label class="mt-2 block">
        <span class="mb-1 block text-sm font-medium text-fg">{t('api.passwordLabel')}</span>
        <input type="password" autocomplete="current-password" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={basicPass} data-testid="secret-password" />
      </label>
    {/if}
    {#each secretHeaders as h (h.name)}
      <label class="mt-3 block">
        <span class="mb-1 block text-sm font-medium text-fg">{h.name}</span>
        <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={headerSecretValues[h.name]} data-testid={`secret-header-${h.name}`} />
      </label>
    {/each}

    <p class="mt-3 text-sm text-muted" role="status">{t('api.authMemoryNote')}</p>

    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onCancel}>
        {t('api.back')}
      </button>
      <button type="button" class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop" onclick={submit} data-testid="secret-submit">
        {t('api.fetchButton')}
      </button>
    </div>
  </div>
</div>
