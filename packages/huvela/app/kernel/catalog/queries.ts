/**
 * The catalog module's composables: its reads and its commands. Exported by the module's client
 * entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, computed, ref, toValue } from 'vue';
import { useI18n, useImansConfirm, useToast } from '#imports';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import { type CatalogItem, type CatalogItems, type CatalogKindDetail, type CatalogKinds, type newItemInput, type relabelInput, catalogOptions } from './types';

const BASE = '/api/huvela/ui/catalog';

/** Every Catalog Kind with how many Organization Items it holds. */
export function useCatalogKinds(): HuvelaQuery<CatalogKinds> {
  return useHuvelaQuery<CatalogKinds>(`${BASE}/kinds`, { isEmpty: data => data.kinds.length === 0 });
}

/** A kind on the Settings page: its official tables and its Organization Items. */
export function useCatalogKind(kind: MaybeRefOrGetter<string>): HuvelaQuery<CatalogKindDetail> {
  return useHuvelaQuery<CatalogKindDetail>(() => `${BASE}/kinds/${encodeURIComponent(toValue(kind))}`);
}

/**
 * The select options of a kind for a form: for a Legal Entity, its pack's Official Items and the
 * Organization Items usable for it, each with its label already chosen for the reader.
 */
export function useCatalogOptions(kind: MaybeRefOrGetter<string>, scope: MaybeRefOrGetter<{ legalEntityId?: string; on?: string }> = {}) {
  const { t, locale } = useI18n();
  const query = useHuvelaQuery<CatalogItems>(`${BASE}/items`, { query: () => ({ kind: toValue(kind), ...toValue(scope) }) });
  const options = computed(() => (query.data ? catalogOptions(query.data, locale.value, key => t(key)) : []));
  return { query, options };
}

export function useAddCatalogItem(): HuvelaCommand<ReturnType<typeof newItemInput>, CatalogItem> {
  return useHuvelaCommand<ReturnType<typeof newItemInput>, CatalogItem>('POST', `${BASE}/items`);
}

export function useRelabelCatalogItem(id: MaybeRefOrGetter<string>): HuvelaCommand<ReturnType<typeof relabelInput>, CatalogItem> {
  return useHuvelaCommand<ReturnType<typeof relabelInput>, CatalogItem>('PATCH', () => `${BASE}/items/${toValue(id)}`);
}

export function useMapCatalogItem(id: MaybeRefOrGetter<string>): HuvelaCommand<{ mapping: { pack: string; code: string } | null }, CatalogItem> {
  return useHuvelaCommand<{ mapping: { pack: string; code: string } | null }, CatalogItem>('PUT', () => `${BASE}/items/${toValue(id)}/mapping`);
}

/** Stops offering an Organization Item from today, after a confirmation. */
export function useDeactivateCatalogItem() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<Record<string, never>, CatalogItem>('POST', () => `${BASE}/items/${target.value}/deactivate`);

  async function run(item: { id: string; version: number }, name: string): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.catalog.deactivate.title', { name }),
      description: t('huvela.catalog.deactivate.description'),
      confirmLabel: t('huvela.catalog.deactivate.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = item.id;
    const done = await command.run({}, { expectedVersion: item.version });
    if (done === undefined) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.catalog.deactivate.done', { name }), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
