/**
 * The structure module's composables: its reads, and the deactivation every list offers. Exported
 * by the module's client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n, useImansConfirm, useToast } from '#imports';
import { type HuvelaQuery, type ListFilterSpec, type ListPage, type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery } from '../screens';
import type {
  EstablishmentRow, IdentifierKinds, LegalEntityRow, StructureChoices, StructureStatus, WorkLocationRow,
} from './forms';

const BASE = '/api/huvela/ui/structure';

/** The Legal Entities, in use only unless `includeInactive`. */
export function useLegalEntities(includeInactive: MaybeRefOrGetter<boolean> = false): HuvelaQuery<readonly LegalEntityRow[]> {
  return useHuvelaQuery<readonly LegalEntityRow[]>(`${BASE}/legal-entities`, {
    query: () => ({ includeInactive: toValue(includeInactive) ? 'true' : undefined }),
    isEmpty: rows => rows.length === 0,
  });
}

/** The Establishments, of one Legal Entity or all, with their attributes today. */
export function useEstablishments(filter: MaybeRefOrGetter<{ legalEntityId?: string | null; includeInactive?: boolean }> = {}): HuvelaQuery<readonly EstablishmentRow[]> {
  return useHuvelaQuery<readonly EstablishmentRow[]>(`${BASE}/establishments`, {
    query: () => {
      const value = toValue(filter);
      return { legalEntityId: value.legalEntityId || undefined, includeInactive: value.includeInactive ? 'true' : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** The Work Locations, of one Establishment or all. */
export function useWorkLocations(filter: MaybeRefOrGetter<{ establishmentId?: string | null; includeInactive?: boolean }> = {}): HuvelaQuery<readonly WorkLocationRow[]> {
  return useHuvelaQuery<readonly WorkLocationRow[]>(`${BASE}/work-locations`, {
    query: () => {
      const value = toValue(filter);
      return { establishmentId: value.establishmentId || undefined, includeInactive: value.includeInactive ? 'true' : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** The filters of the Legal Entities list; each structure list shows the records in use unless `includeInactive`. */
export const LEGAL_ENTITY_FILTERS = {
  includeInactive: { kind: 'flag', param: 'inactive' },
  country: { kind: 'values' },
} as const satisfies ListFilterSpec;

/** The filters of the Establishments list. */
export const ESTABLISHMENT_FILTERS = {
  includeInactive: { kind: 'flag', param: 'inactive' },
  legalEntityId: { kind: 'values', param: 'entity' },
} as const satisfies ListFilterSpec;

/** The filters of the Work Locations list. */
export const WORK_LOCATION_FILTERS = {
  includeInactive: { kind: 'flag', param: 'inactive' },
  kind: { kind: 'values' },
  establishmentId: { kind: 'values', param: 'establishment' },
} as const satisfies ListFilterSpec;

/** One page of the Legal Entities, found by name or by tax identifier with or without its mask. */
export function useLegalEntityList(list: ListReadState): HuvelaQuery<ListPage<LegalEntityRow> & { readonly countries: readonly string[] }> {
  return useHuvelaList<ListPage<LegalEntityRow> & { readonly countries: readonly string[] }>(`${BASE}/legal-entities/search`, list);
}

/** One page of the Establishments, found by Legal Entity, name, city or registration number. */
export function useEstablishmentList(list: ListReadState): HuvelaQuery<ListPage<EstablishmentRow>> {
  return useHuvelaList<ListPage<EstablishmentRow>>(`${BASE}/establishments/search`, list);
}

/** One page of the Work Locations, found by name, Establishment or city. */
export function useWorkLocationList(list: ListReadState): HuvelaQuery<ListPage<WorkLocationRow>> {
  return useHuvelaList<ListPage<WorkLocationRow>>(`${BASE}/work-locations/search`, list);
}

/** Whether the first run is due, and how many records are in use. */
export function useStructureStatus(): HuvelaQuery<StructureStatus> {
  return useHuvelaQuery<StructureStatus>(`${BASE}/status`);
}

/** What pickers offer: the records in use today. */
export function useStructureChoices(): HuvelaQuery<StructureChoices> {
  return useHuvelaQuery<StructureChoices>(`${BASE}/choices`);
}

/** The identifier kinds a form offers for a country (an ISO 3166-1 alpha-2 code). */
export function useIdentifierKinds(country: MaybeRefOrGetter<string>): HuvelaQuery<IdentifierKinds> {
  return useHuvelaQuery<IdentifierKinds>(`${BASE}/identifier-kinds`, {
    query: () => ({ country: toValue(country).trim().toUpperCase() || 'XX' }),
  });
}

type Deactivatable = 'legal-entities' | 'establishments' | 'work-locations';

/**
 * Deactivates one record from today, after a yes/no confirmation; tells the outcome in a toast and
 * resolves `true` once it is done.
 */
export function useDeactivation(record: Deactivatable) {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `${BASE}/${record}/${target.value}/deactivate`);

  async function run(row: { id: string; version: number }, name: string): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.structure.deactivate.title', { name }),
      description: t(`huvela.structure.deactivate.description.${record}`),
      confirmLabel: t('huvela.structure.deactivate.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = row.id;
    const done = await command.run({}, { expectedVersion: row.version });
    if (done === undefined && command.failure) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.structure.deactivate.done', { name }), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
