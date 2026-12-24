/**
 * The calendar module's composables: a calendar's year, whether there is any structure to show,
 * and the removal of an Organization day. Exported by the module's client entry (`./index.ts`).
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n, useImansConfirm, useToast } from '#imports';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { StructureChoices } from '../structure';
import type { CalendarDayRow, CalendarYearView } from './types';

/** What a calendar is shown for: an Establishment, else its Legal Entity. */
export interface CalendarSelection {
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly year: number;
}

/** A calendar's year: holidays with their source, coverage and versions, or the stale result. */
export function useCalendarYear(selection: MaybeRefOrGetter<CalendarSelection>): HuvelaQuery<CalendarYearView> {
  return useHuvelaQuery<CalendarYearView>('/api/huvela/ui/calendar/year', {
    query: () => {
      const value = toValue(selection);
      return value.establishmentId
        ? { establishmentId: value.establishmentId, year: value.year }
        : { legalEntityId: value.legalEntityId, year: value.year };
    },
  });
}

/** The structure the page picks from; empty while no Legal Entity exists. */
export function useCalendarStructure(): HuvelaQuery<StructureChoices> {
  return useHuvelaQuery<StructureChoices>('/api/huvela/ui/structure/choices', {
    isEmpty: choices => choices.legalEntities.length === 0,
  });
}

/** Removes an Organization day after a yes/no confirmation; resolves `true` once it is done. */
export function useRemoveCalendarDay() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<Record<string, never>, CalendarDayRow>('DELETE', () => `/api/huvela/ui/calendar/days/${target.value}`);

  async function run(day: { id: string; version: number }, name: string): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.calendar.remove.title', { name }),
      description: t('huvela.calendar.remove.description'),
      confirmLabel: t('huvela.calendar.remove.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = day.id;
    const done = await command.run({}, { expectedVersion: day.version });
    if (!done) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.calendar.remove.done', { name }), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
