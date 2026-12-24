/**
 * The `arrangements` group's reads, as screens use them (`app/kernel/screens/README.md`).
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';
import type { ScheduleChoices, TimeTabView, WorkingTimeCatalogue } from './types';

/** Work Schedules, Shift Templates and Crews, for the schedules page. */
export function useWorkingTimeCatalogue() {
  return useHuvelaQuery<WorkingTimeCatalogue>('/api/huvela/ui/worktime/catalogue', {
    isEmpty: catalogue => catalogue.schedules.length === 0 && catalogue.templates.length === 0,
  });
}

/** The schedules and Crews a Movement step offers for a Legal Entity and an Establishment. */
export function useScheduleChoices(legalEntityId: MaybeRefOrGetter<string | null | undefined>, establishmentId: MaybeRefOrGetter<string | null | undefined>) {
  return useHuvelaQuery<ScheduleChoices>('/api/huvela/ui/worktime/schedule-choices', {
    query: () => ({ legalEntityId: toValue(legalEntityId) || undefined, establishmentId: toValue(establishmentId) || undefined }),
  });
}

/** The Person Record's Time tab. */
export function useTimeTab(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<TimeTabView>('/api/huvela/ui/worktime/time-tab', {
    query: () => ({ personId: toValue(personId) }),
    isEmpty: view => view.relationships.length === 0,
  });
}
