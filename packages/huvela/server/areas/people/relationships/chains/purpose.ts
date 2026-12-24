/**
 * The personnel record's purpose around an end: when a relationship's last day has passed, the
 * `identity/lifecycle` group records the record's retention transitions (the profile and emergency
 * contacts at once when nothing else is left, the rest after the operational window); a
 * reinstatement or a cancelled termination reactivates it. A future last day ends nothing yet: due
 * work (`people.relationshipEnded`) says it on the day after, if the end still holds then.
 */
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { afterRelationshipEnded, reactivateRecord } from '../../identity/lifecycle/retention';
import { relationshipKind, relationshipToday } from '../core/kinds';
import { findRelationship } from '../core/rows';

export const relationshipEndedWork = defineWorkKind('people.relationshipEnded', z.object({ relationshipId: Id.schema, endedFrom: LocalDate.schema }));

const endedKey = (relationshipId: Id) => `relationship-ended:${relationshipId}`;

interface Subject {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/**
 * After a termination is applied: records the end now when the last day has passed, otherwise
 * schedules the check for the day after the last day, in the Legal Entity's zone.
 */
export async function afterEnd(ctx: CommandContext, subject: Subject, lastDay: LocalDate): Promise<void> {
  const from = LocalDate.addDays(lastDay, 1);
  if (LocalDate.compare(from, relationshipToday(ctx)) <= 0) {
    await afterRelationshipEnded(ctx, subject, lastDay);
    return;
  }
  const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  await schedule(ctx, relationshipEndedWork, {
    subject: { kind: relationshipKind, id: subject.id },
    key: endedKey(subject.id),
    due: { date: from, timeZone: entity.timeZone },
    payload: { relationshipId: subject.id, endedFrom: from },
  });
}

/** After a termination is cancelled or reinstated: no end is pending, and a restricted record is active again. */
export async function afterResume(ctx: CommandContext, subject: Subject): Promise<void> {
  await cancel(ctx, relationshipEndedWork, { key: endedKey(subject.id) });
  await reactivateRecord(ctx, subject);
}

/** The due work: the end still holds (it was neither cancelled nor reinstated), so it is recorded. Idempotent. */
export async function onRelationshipEnded(ctx: CommandContext, work: DueWork<{ relationshipId: Id; endedFrom: LocalDate }>): Promise<void> {
  const row = await findRelationship(ctx, work.payload.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'confirmed' || row.endDate === null) return;
  if (LocalDate.compare(LocalDate.addDays(row.endDate, 1), work.payload.endedFrom) !== 0) return;
  await afterRelationshipEnded(ctx, row, row.endDate);
  await recordAuditEvent(ctx, {
    action: 'people.relationship.ended',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
}
