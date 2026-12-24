/**
 * The audience module's composables: the options a criterion offers, the Named Audiences, a
 * version's description, the people search and the live preview. Exported by the module's client
 * entry (`./index.ts`); the components of this folder import them from here.
 *
 * The options are the structure kernel's choices (Legal Entities, Establishments, Work Locations)
 * and the open units and offered Jobs of `GET /api/huvela/ui/org/choices`, the pickers' route of the
 * org area, read over HTTP (a kernel never imports an area).
 */
import { type ComputedRef, type MaybeRefOrGetter, computed, ref, shallowRef, toValue, watch } from 'vue';
import { watchDebounced } from '@vueuse/core';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../screens';
import { useStructureChoices } from '../structure';
import type {
  AudienceDefinition, AudienceDescription, AudiencePerson, AudiencePreview, NamedAudience, OptionLabels, PreviewDimension, ValueSource,
} from './builder';

const BASE = '/api/huvela/ui/audience';

/** What `GET /api/huvela/ui/org/choices` returns that the picker reads. */
interface OrgChoices {
  readonly units: readonly { readonly id: string; readonly parentId: string | null; readonly name: string; readonly depth: number }[];
  readonly jobs: readonly { readonly id: string; readonly code: string; readonly title: string }[];
}

export interface PickerOption {
  readonly value: string;
  readonly label: string;
}

/** The options of each criterion that takes records, and their labels for summaries. */
export interface CriterionOptions {
  readonly items: Readonly<Partial<Record<ValueSource, readonly PickerOption[]>>>;
  readonly labels: OptionLabels;
  readonly ready: boolean;
}

export function useCriterionOptions(): ComputedRef<CriterionOptions> {
  const structure = useStructureChoices();
  const org = useHuvelaQuery<OrgChoices>('/api/huvela/ui/org/choices');
  return computed<CriterionOptions>(() => {
    const items: Partial<Record<ValueSource, readonly PickerOption[]>> = {
      legal_entity: (structure.data?.legalEntities ?? []).map(entity => ({ value: entity.id, label: entity.name })),
      establishment: (structure.data?.establishments ?? []).map(establishment => ({ value: establishment.id, label: establishment.name })),
      work_location: (structure.data?.workLocations ?? []).map(location => ({ value: location.id, label: location.name })),
      unit: (org.data?.units ?? []).map(unit => ({ value: unit.id, label: unit.name })),
      job: (org.data?.jobs ?? []).map(job => ({ value: job.id, label: job.title })),
    };
    const labels = Object.fromEntries(Object.entries(items).map(([source, options]) => [source, new Map((options ?? []).map(option => [option.value, option.label]))])) as OptionLabels;
    return { items, labels, ready: structure.data !== undefined && org.data !== undefined };
  });
}

/** The Named Audiences, by name. */
export function useNamedAudiences(): HuvelaQuery<readonly NamedAudience[]> {
  return useHuvelaQuery<{ items: readonly NamedAudience[] }, readonly NamedAudience[]>(`${BASE}/named`, {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

/** One version's criteria and Persons, for a summary; nothing is read while `version` is empty. */
export function useAudienceDescription(version: MaybeRefOrGetter<string | null>): { readonly value: AudienceDescription | null } {
  const fetcher = useScreensFetch();
  const description = shallowRef<AudienceDescription | null>(null);
  watch(() => toValue(version), async (id) => {
    description.value = null;
    if (!id) return;
    try {
      description.value = await fetcher(`${BASE}/versions/${encodeURIComponent(id)}`) as AudienceDescription;
    }
    catch {
      description.value = null;
    }
  }, { immediate: true });
  return description;
}

/** Reads one version's description once, to start a draft from it. */
export function useReadAudience(): (version: string) => Promise<AudienceDescription> {
  const fetcher = useScreensFetch();
  return async version => fetcher(`${BASE}/versions/${encodeURIComponent(version)}`) as Promise<AudienceDescription>;
}

/** Persons inside the author's cover whose names match the search text. */
export function useAudiencePeopleSearch(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly AudiencePerson[]> {
  return useHuvelaQuery<readonly AudiencePerson[]>(`${BASE}/people`, {
    query: () => ({ text: toValue(text).trim() }),
    isEmpty: items => items.length === 0,
  });
}

/**
 * The preview of a definition, read again shortly after it or the dimension changes. `definition`
 * is `null` while the draft addresses nobody: nothing is asked then.
 */
export function useAudiencePreview(
  definition: MaybeRefOrGetter<AudienceDefinition | null>,
  options: { by: MaybeRefOrGetter<PreviewDimension | null>; on?: MaybeRefOrGetter<string | null | undefined> },
) {
  const command = useHuvelaCommand<{ definition: AudienceDefinition; by?: PreviewDimension; on?: string }, AudiencePreview>('POST', `${BASE}/preview`);
  const preview = shallowRef<AudiencePreview | null>(null);
  const asked = ref(0);
  const source = computed(() => ({ definition: toValue(definition), by: toValue(options.by), on: toValue(options.on) ?? null }));
  watchDebounced(source, async (next) => {
    asked.value += 1;
    const ticket = asked.value;
    if (!next.definition) {
      preview.value = null;
      return;
    }
    const result = await command.run({ definition: next.definition, ...(next.by ? { by: next.by } : {}), ...(next.on ? { on: next.on } : {}) });
    if (ticket === asked.value) preview.value = result ?? null;
  }, { debounce: 400, deep: true, immediate: true });
  return {
    get preview() {
      return preview.value;
    },
    get pending() {
      return command.pending;
    },
    get message() {
      return command.message;
    },
  };
}
