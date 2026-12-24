/**
 * The engine group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/journeys`.
 */
import { type MaybeRefOrGetter, computed, ref, shallowRef, toValue } from 'vue';
import { describeFailure, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';
import type {
  Board, DateChangePreview, DueRule, HoldingsView, ItemOwner, JourneyCard, JourneyChanged, JourneyKind, JourneyView, MyJourneys, Predicate, Resolution, TemplateDefinition,
  TemplateDetail, TemplateSummary, WaiverClass,
} from './types';

const BASE = '/api/huvela/ui/journeys';

export function useJourneyBoard(filters: MaybeRefOrGetter<{ kind?: JourneyKind | null; legalEntityId?: string | null }> = {}) {
  return useHuvelaQuery<Board>(`${BASE}/board`, {
    query: () => {
      const value = toValue(filters);
      return { kind: value.kind ?? undefined, legalEntityId: value.legalEntityId ?? undefined };
    },
    isEmpty: board => board.cards.length === 0,
  });
}

export function useJourney(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<JourneyView>(() => `${BASE}/${encodeURIComponent(toValue(id))}`);
}

/** The Journeys of a Person (the Person Record tab). */
export function useJourneysOf(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<JourneyCard[]>(`${BASE}/of`, { query: () => ({ personId: toValue(personId) }), isEmpty: rows => rows.length === 0 });
}

export function useMyJourneys() {
  return useHuvelaQuery<MyJourneys>(`${BASE}/mine`, { isEmpty: mine => mine.journeys.length === 0 });
}

export function useTeamJourneys() {
  return useHuvelaQuery<JourneyCard[]>(`${BASE}/team`, { isEmpty: rows => rows.length === 0 });
}

export function useJourneyTemplates() {
  return useHuvelaQuery<TemplateSummary[]>(`${BASE}/templates`, { isEmpty: rows => rows.length === 0 });
}

export function useJourneyTemplate(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<TemplateDetail>(() => `${BASE}/templates/${encodeURIComponent(toValue(id))}`);
}

/**
 * The resolver's answer for the editor's preview, read on demand (`run`) for one relationship on a
 * date: the template's draft, else its version in force.
 */
export function useResolution() {
  const { t } = useI18n();
  const fetcher = useScreensFetch();
  const data = shallowRef<Resolution | null>(null);
  const pending = ref(false);
  const message = ref<string | null>(null);
  async function run(input: { templateId: string; relationshipId: string; date: string }): Promise<void> {
    pending.value = true;
    message.value = null;
    try {
      data.value = await fetcher(`${BASE}/resolve`, { query: { ...input } }) as Resolution;
    }
    catch (error) {
      const failure = describeFailure(error);
      data.value = null;
      message.value = t(failure.i18nKey, { ...failure.params });
    }
    finally {
      pending.value = false;
    }
  }
  return { data, pending, message, run };
}

export function useHoldings(input: MaybeRefOrGetter<{ relationshipId: string; date: string }>) {
  return useHuvelaQuery<HoldingsView>(`${BASE}/holdings`, { query: () => ({ ...toValue(input) }), isEmpty: view => view.holdings.length === 0 && view.sources.length === 0 });
}

/** The Legal Entities, Establishments, Work Locations, units and Jobs a condition may name. */
export function useConditionOptions() {
  const structure = useStructureChoices();
  const org = useHuvelaQuery<{ units: readonly { id: string; name: string }[]; jobs: readonly { id: string; title: string }[] }>('/api/huvela/ui/org/choices');
  return computed(() => ({
    legal_entity: (structure.data?.legalEntities ?? []).map(item => ({ value: item.id, label: item.name })),
    establishment: (structure.data?.establishments ?? []).map(item => ({ value: item.id, label: item.name })),
    work_location: (structure.data?.workLocations ?? []).map(item => ({ value: item.id, label: item.name })),
    unit: (org.data?.units ?? []).map(item => ({ value: item.id, label: item.name })),
    job: (org.data?.jobs ?? []).map(item => ({ value: item.id, label: item.title })),
  }));
}

export interface SaveDraftBody {
  readonly templateId?: string | null;
  readonly kind: JourneyKind;
  readonly name: string;
  readonly selection: readonly Predicate[];
  readonly definition: TemplateDefinition;
  readonly autoOpen?: boolean;
}

/** Every engine command the screens send, by route. */
export function useJourneyCommands() {
  return {
    saveDraft: useHuvelaCommand<SaveDraftBody, TemplateDetail>('POST', `${BASE}/templates`),
    publish: useHuvelaCommand<{ templateId: string }, TemplateDetail>('POST', `${BASE}/templates/publish`),
    retire: useHuvelaCommand<{ templateId: string; reason: string }, TemplateDetail>('POST', `${BASE}/templates/retire`),
    reorder: useHuvelaCommand<{ kind: JourneyKind; templateIds: string[] }, TemplateSummary[]>('POST', `${BASE}/templates/reorder`),
    release: useHuvelaCommand<{ journeyId: string }, JourneyChanged>('POST', `${BASE}/release`),
    cancel: useHuvelaCommand<{ journeyId: string; reason: string }, JourneyChanged>('POST', `${BASE}/cancel`),
    bindRole: useHuvelaCommand<{ journeyId: string; role: string; personId: string }, JourneyChanged>('POST', `${BASE}/roles`),
    addTask: useHuvelaCommand<{ journeyId: string; title: string; phase: string; owner: ItemOwner; due: DueRule | null; reason: string }, JourneyChanged>('POST', `${BASE}/tasks`),
    waive: useHuvelaCommand<{ journeyId: string; itemKey: string; reasonClass: WaiverClass; note: string; followUpOn: string | null }, JourneyChanged>('POST', `${BASE}/waive`),
    previewDates: useHuvelaCommand<{ journeyId: string; referenceDates: Record<string, string> }, DateChangePreview>('POST', `${BASE}/dates/preview`),
    applyDates: useHuvelaCommand<{ journeyId: string; referenceDates: Record<string, string>; reason: string }, DateChangePreview>('POST', `${BASE}/dates`),
  };
}
