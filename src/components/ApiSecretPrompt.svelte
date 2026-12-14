<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import ModalShell from './ui/ModalShell.svelte';
  import Button from './ui/Button.svelte';
  import TextInput from './ui/TextInput.svelte';
  import Field from './ui/Field.svelte';
  import type { ApiConnection } from '../lib/api/connections.js';
  import type { ApiRecipeSecrets } from '../lib/api/recipe-fetch.js';

  interface Props {
    connection: ApiConnection;
    onSubmit: (secrets: ApiRecipeSecrets) => void;
    onCancel: () => void;
  }
  let { connection, onSubmit, onCancel }: Props = $props();

  // Focus/trap/ESC: ModalShell (Fase 3); eerste secret-veld krijgt focus.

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

</script>

<ModalShell open={true} title={t('api.secretPromptTitle')} onClose={onCancel} size="sm" testId="api-secret-prompt">
  <p class="font-mono text-xs text-faint">{connection.method} {connection.url}</p>

  {#if connection.auth.kind === 'bearer'}
    <Field label={t('api.tokenLabel')} forId="secret-token" class="mt-4">
      <TextInput id="secret-token" type="password" autocomplete="off" bind:value={token} data-testid="secret-token" />
    </Field>
  {:else if connection.auth.kind === 'api-key'}
    <Field label={t('api.apiKeyValueLabel')} forId="secret-apikey" class="mt-4">
      <TextInput id="secret-apikey" type="password" autocomplete="off" bind:value={apiKeyValue} data-testid="secret-apikey" />
    </Field>
  {:else if connection.auth.kind === 'basic'}
    <p class="mt-4 text-sm text-muted">{connection.auth.username}</p>
    <Field label={t('api.passwordLabel')} forId="secret-password" class="mt-2">
      <TextInput id="secret-password" type="password" autocomplete="current-password" bind:value={basicPass} data-testid="secret-password" />
    </Field>
  {/if}
  {#each secretHeaders as h (h.name)}
    <Field label={h.name} forId={`secret-header-${h.name}`} class="mt-3">
      <TextInput id={`secret-header-${h.name}`} type="password" autocomplete="off" bind:value={headerSecretValues[h.name]} data-testid={`secret-header-${h.name}`} />
    </Field>
  {/each}

  <p class="mt-3 text-sm text-muted" role="status">{t('api.authMemoryNote')}</p>

  {#snippet footer()}
    <Button variant="secondary" onclick={onCancel}>{t('api.back')}</Button>
    <Button variant="primary" onclick={submit} data-testid="secret-submit">{t('api.fetchButton')}</Button>
  {/snippet}
</ModalShell>
