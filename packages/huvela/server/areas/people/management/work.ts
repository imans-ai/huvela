/**
 * The group's due work (ADR 0012). The scheduler names kinds without underscores, so the session
 * log's `people.acting_ending` and `people.manager_missing` are `people.actingEnding` and
 * `people.managerMissing`.
 *
 * - `people.actingEnding`: due a week before an acting appointment's last day (or on the day it is
 *   recorded, when that is sooner); tells the Acting Manager. Moved when the appointment is ended
 *   early, cancelled with it.
 * - `people.managerMissing`: due on the first day a relationship has nobody managing it while it is
 *   not the top of the tree (an explicit manager who left, a unit with no head up to the root).
 *   Nothing is reassigned: the handler records the fact and runs the registered manager-missing
 *   reactions (the requirements group opens HR's Task).
 *
 * Both conditions are also computed at read time: "My team" shows acting periods with their end,
 * and the people list's "manager missing" worklist reads the projection. Handlers re-read state
 * and are idempotent.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { relationshipKind } from '../relationships/core/kinds';
import { findRelationship } from '../relationships/core/rows';
import { appointmentKind, managementToday } from './kinds';
import { notifyActingEnding } from './notices';
import { managerMissingReactions } from './ports';
import { edgesOn } from './projection';
import { peopleManagementAppointment } from './schema';

export const actingEndingWork = defineWorkKind('people.actingEnding', z.object({ appointmentId: Id.schema, until: LocalDate.schema }));
export const managerMissingWork = defineWorkKind('people.managerMissing', z.object({ relationshipId: Id.schema, from: LocalDate.schema }));

/** Days before an acting appointment's last day the Acting Manager is reminded. */
const ACTING_LEAD_DAYS = 7;

const actingKey = (appointmentId: Id) => `acting-ending:${appointmentId}`;
const missingKey = (relationshipId: Id, from: LocalDate) => `manager-missing:${relationshipId}:${from}`;

export async function watchActingEnd(ctx: CommandContext, input: { appointmentId: Id; until: LocalDate }): Promise<void> {
  const due = LocalDate.max(LocalDate.addDays(input.until, -ACTING_LEAD_DAYS), managementToday(ctx));
  await schedule(ctx, actingEndingWork, {
    subject: { kind: appointmentKind, id: input.appointmentId },
    key: actingKey(input.appointmentId),
    due: { date: due, timeZone: TimeZone.utc },
    payload: { appointmentId: input.appointmentId, until: input.until },
  });
}

export async function stopWatchingActingEnd(ctx: CommandContext, appointmentId: Id): Promise<void> {
  await cancel(ctx, actingEndingWork, { key: actingKey(appointmentId) });
}

export async function watchMissingManager(ctx: CommandContext, input: { relationshipId: Id; from: LocalDate }): Promise<void> {
  const due = LocalDate.max(input.from, managementToday(ctx));
  await schedule(ctx, managerMissingWork, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    key: missingKey(input.relationshipId, input.from),
    due: { date: due, timeZone: TimeZone.utc },
    payload: { relationshipId: input.relationshipId, from: input.from },
  });
}

export async function onActingEnding(ctx: CommandContext, work: DueWork<{ appointmentId: Id; until: LocalDate }>): Promise<void> {
  const [row] = await ctx.tx.select().from(peopleManagementAppointment)
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), eq(peopleManagementAppointment.id, work.payload.appointmentId)))
    .limit(1);
  if (!row || row.cancelledAt !== null || row.untilDate !== work.payload.until) return;
  const appointee = await findRelationship(ctx, row.relationshipId).catch(() => null);
  if (!appointee) return;
  await notifyActingEnding(ctx, { appointmentId: row.id, personId: appointee.personId, until: work.payload.until });
  await recordAuditEvent(ctx, {
    action: 'people.management_appointment.ending_notified',
    subject: { kind: appointmentKind, id: row.id, personId: appointee.personId, legalEntityId: appointee.legalEntityId, employmentRelationshipId: appointee.id },
  });
}

export async function onManagerMissing(ctx: CommandContext, work: DueWork<{ relationshipId: Id; from: LocalDate }>): Promise<void> {
  const on = LocalDate.max(work.payload.from, managementToday(ctx));
  const edge = (await edgesOn(ctx, on)).get(work.payload.relationshipId);
  if (!edge || !edge.missing) return;
  const row = await findRelationship(ctx, work.payload.relationshipId).catch(() => null);
  if (!row) return;
  await recordAuditEvent(ctx, {
    action: 'people.manager.found_missing',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
  for (const reaction of managerMissingReactions()) await reaction.react(ctx, { relationshipId: row.id, on });
}
