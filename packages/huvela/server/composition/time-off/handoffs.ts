/**
 * Composition registration of the hand-offs of the `time-off` area: the change journal payroll
 * reads, kept from the area's absence events. Time tracking registers its `attendanceGaps` and
 * work-pattern providers, and payroll its Input Source and completers, from their own composition
 * files (see `absences/handoffs/contracts.ts` and
 * `formalities/handoffs/completers.ts`). Run at boot by `server/composition/time-off.ts`, after the
 * groups.
 */
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, absenceReturnRecorded, journalAbsenceEvent } from '../../areas/time-off';
import { markDirty } from '../../areas/worktime';
import { subscribe } from '../../kernel/outbox';
import { LocalDate } from '../../kernel/time';

export function register(): void {
  for (const [eventType, name, change] of [
    [absenceRecorded, 'time-off.journalRecorded', 'added'],
    [absenceChanged, 'time-off.journalChanged', 'changed'],
    [absenceCorrected, 'time-off.journalCorrected', 'changed'],
    [absenceCancelled, 'time-off.journalCancelled', 'cancelled'],
  ] as const) {
    subscribe(eventType, {
      name,
      handle: async (ctx, event) => {
        await journalAbsenceEvent(ctx, { eventId: event.id, absenceId: event.data.absenceId, change, touchedFrom: event.data.touchedFrom, touchedTo: event.data.touchedTo });
        await markDirty(ctx, { relationshipId: event.data.relationshipId, legalEntityId: event.data.legalEntityId,
          from: event.data.touchedFrom, to: event.data.touchedTo ? LocalDate.addDays(event.data.touchedTo, -1) : null, cause: 'absence' });
      },
    });
  }
  subscribe(absenceReturnRecorded, { name: 'time-off.journalReturn', async handle(ctx, event) {
    await journalAbsenceEvent(ctx, { eventId: event.id, absenceId: event.data.absenceId, change: 'changed', touchedFrom: event.data.touchedFrom, touchedTo: event.data.touchedTo });
  } });
}
