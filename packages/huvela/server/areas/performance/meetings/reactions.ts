/**
 * How 1:1 Series react to a change of reporting line: `people.management.changed.v1` ends the
 * `manager_report` series whose manager is no longer the report's (`reconcileManagerSeries`). A
 * change dated in the future is checked again by the group's own due work on its effective date,
 * because no event fires that day. Both handlers re-read the series and are idempotent. Registered
 * from the group's composition file, with the subject kinds of its records.
 */
import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id, type SubjectRef } from '../../../kernel/ids';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { meetingsToday, reconcileManagerSeries } from './series';

/** The check of a future-dated change of reporting line, on its effective date. */
export const managerSeriesCheck = defineWorkKind('performance.managerSeriesCheck', z.object({
  on: LocalDate.schema,
  relationshipIds: z.array(Id.schema).nullable(),
}));

export interface ManagementChange {
  readonly eventId: Id;
  readonly subject: SubjectRef;
  readonly effectiveDate: LocalDate;
  /** `null` when the change names units only: every manager series is checked. */
  readonly relationshipIds: readonly Id[] | null;
}

/** The subscriber's work: the change applies now (dated today or earlier), or is checked again on its date. */
export async function onManagementChanged(ctx: CommandContext, change: ManagementChange): Promise<void> {
  if (LocalDate.compare(change.effectiveDate, meetingsToday(ctx)) > 0) {
    await schedule(ctx, managerSeriesCheck, {
      subject: change.subject,
      key: `management-change:${change.eventId}`,
      due: { date: change.effectiveDate, timeZone: TimeZone.utc },
      payload: { on: change.effectiveDate, relationshipIds: change.relationshipIds ? [...change.relationshipIds] : null },
    });
    return;
  }
  await reconcileManagerSeries(ctx, { relationshipIds: change.relationshipIds, on: change.effectiveDate });
}
