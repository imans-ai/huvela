/**
 * What follows every change that can alter `managerOf`, in the same transaction: the projection is
 * rebuilt from the change's date on, and from what changed the group publishes
 * `people.management.changed.v1`, records one audit event per report whose manager changed (when
 * the change came from another module's event; a command records its own), tells the managers who
 * gain or lose a report from today on, and watches every missing manager.
 *
 * Called by the group's commands after their write and by its reactions to other modules' events
 * (an applied Movement carries any Reporting Line or Assignment change).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id, SubjectRef } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { displayNames } from '../identity/persons/names';
import { relationshipKind } from '../relationships/core/kinds';
import { peopleRelationship } from '../relationships/core/schema';
import { managementChanged } from './events';
import { managementToday } from './kinds';
import { notifyIncoming, notifyLeaving } from './notices';
import { type EdgeChange, type RebuildResult, rebuildEdges } from './projection';
import { watchMissingManager } from './work';

export interface AfterChangeInput {
  /** The first date the change may alter. */
  readonly from: LocalDate;
  /** The record that caused it, as the event's subject. */
  readonly subject: SubjectRef;
  readonly unitIds?: readonly Id[];
  /** Record an audit event per report whose manager changed (a reaction; a command records its own). */
  readonly audit?: boolean;
}

async function personsOf(ctx: CommandContext, relationshipIds: readonly Id[]) {
  const ids = [...new Set(relationshipIds)];
  if (ids.length === 0) return new Map<Id, { personId: Id; legalEntityId: Id }>();
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids)));
  return new Map(rows.map(row => [row.id, { personId: row.personId, legalEntityId: row.legalEntityId }]));
}

/** Tells each manager who gains or loses a report on a date from today on. */
async function notifyManagers(ctx: CommandContext, changes: readonly EdgeChange[]): Promise<void> {
  const today = managementToday(ctx);
  const relevant = changes.filter(change => LocalDate.compare(change.on, today) >= 0 && change.before?.relationshipId !== change.after?.relationshipId);
  if (relevant.length === 0) return;
  const persons = await personsOf(ctx, relevant.flatMap(change => [
    change.relationshipId,
    ...(change.before?.relationshipId ? [change.before.relationshipId] : []),
    ...(change.after?.relationshipId ? [change.after.relationshipId] : []),
  ]));
  const reportPersons = relevant.flatMap((change) => {
    const person = persons.get(change.relationshipId)?.personId;
    return person ? [person] : [];
  });
  const names = await displayNames(ctx, { personIds: reportPersons, purpose: 'everyday' });
  for (const change of relevant) {
    const reportPerson = persons.get(change.relationshipId)?.personId;
    const name = reportPerson ? names.get(reportPerson) : undefined;
    if (!name) continue;
    const gaining = change.after?.relationshipId ? persons.get(change.after.relationshipId)?.personId : undefined;
    const losing = change.before?.relationshipId ? persons.get(change.before.relationshipId)?.personId : undefined;
    if (gaining) await notifyIncoming(ctx, { managerPersonId: gaining, reportRelationshipId: change.relationshipId, name, on: change.on });
    if (losing) await notifyLeaving(ctx, { managerPersonId: losing, reportRelationshipId: change.relationshipId, name, lastDay: LocalDate.addDays(change.on, -1) });
  }
}

/** Rebuilds the projection from `from` and does everything that follows from what changed. */
export async function afterManagementChange(ctx: CommandContext, input: AfterChangeInput): Promise<RebuildResult> {
  const result = await rebuildEdges(ctx, { from: input.from });
  const changed = [...new Set(result.changes.map(change => change.relationshipId))];
  if (changed.length > 0 || (input.unitIds?.length ?? 0) > 0) {
    const first = result.changes.map(change => change.on).sort(LocalDate.compare)[0] ?? input.from;
    await publish(ctx, managementChanged, {
      subject: input.subject,
      data: {
        effectiveDate: first,
        ...(changed.length > 0 ? { relationshipIds: changed } : {}),
        ...(input.unitIds && input.unitIds.length > 0 ? { unitIds: [...input.unitIds] } : {}),
      },
    });
  }
  if (input.audit && changed.length > 0) {
    const persons = await personsOf(ctx, changed);
    for (const id of changed) {
      const person = persons.get(id);
      await recordAuditEvent(ctx, {
        action: 'people.manager.resolved_again',
        subject: { kind: relationshipKind, id, ...(person ? { personId: person.personId, legalEntityId: person.legalEntityId } : {}), employmentRelationshipId: id },
        reason: 'A change elsewhere altered who manages this relationship',
      });
    }
  }
  await notifyManagers(ctx, result.changes);
  const today = managementToday(ctx);
  for (const interval of result.intervals) {
    if (!interval.missing) continue;
    if (interval.to !== null && LocalDate.compare(interval.to, today) <= 0) continue;
    await watchMissingManager(ctx, { relationshipId: interval.reportRelationshipId, from: interval.from });
  }
  return result;
}
