/**
 * Visibility Restrictions: HR or the privacy officer removes a Person from every directory read
 * (directory, search, typeahead, birthdays, exports) and leaves a placeholder in the org chart, for
 * a period, with a reason. Its own Permission (`huvela.visibility.restrict`, through a Grant only),
 * never about oneself, audited, announced by `people.visibilityRestriction.changed.v1`.
 *
 * - `setVisibilityRestriction(ctx, { personId, reason, validFrom?, validTo? })`: from today or a
 *   later day; one restriction at a time per Person.
 * - `liftVisibilityRestriction(ctx, { restrictionId, on?, reason? }, { expectedVersion })`: from
 *   today or a later day; the row stays as the record of the decision.
 * - `visibilityRestrictions(ctx, { personId })`: a Person's restrictions with their state, for the
 *   Person Record.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import {
  type RestrictionRead, type RestrictionRow, authorizeRestriction, findRestriction, insertRestriction, liftRestrictionRow, overlapsExisting, personExists,
  restrictionsOf,
} from './directory-at';
import { restrictionState } from './domain/listing';
import { notFound, refuse } from './errors';
import { visibilityRestrictionChanged } from './events';
import { directoryToday, visibilityRestrictionKind } from './kinds';
import { peopleVisibilityRestriction } from './schema';

export interface SetRestrictionInput {
  /** For the demo and imports; generated otherwise. */
  readonly id?: Id;
  readonly personId: Id;
  readonly reason: string;
  /** Default today. */
  readonly validFrom?: LocalDate | null;
  /** The last day; `null` or absent: until lifted. */
  readonly validTo?: LocalDate | null;
}

export interface LiftRestrictionInput {
  readonly restrictionId: Id;
  /** The first day it no longer applies; default today. */
  readonly on?: LocalDate | null;
  readonly reason?: string | null;
}

export interface RestrictionView extends RestrictionRead {
  readonly state: 'scheduled' | 'in_force' | 'ended' | 'lifted';
}

const actorOf = (ctx: CommandContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

function viewOf(row: RestrictionRow, today: LocalDate): RestrictionView {
  return {
    id: row.id,
    personId: row.personId,
    validFrom: row.validFrom,
    validTo: row.validTo,
    liftedOn: row.liftedOn,
    reason: row.reason,
    liftReason: row.liftReason,
    setBy: row.setBy,
    liftedBy: row.liftedBy,
    createdAt: String(row.createdAt),
    version: row.version,
    state: restrictionState({ validFrom: row.validFrom, validTo: row.validTo, liftedOn: row.liftedOn }, today),
  };
}

/**
 * Writes a restriction with its audit event and its event. The caller authorized it and checked
 * the period: the command below, or the demo, which seeds one that started in the past.
 */
export async function recordRestriction(ctx: CommandContext, input: { id?: Id; personId: Id; reason: string; validFrom: LocalDate; validTo: LocalDate | null }): Promise<RestrictionRow> {
  const row = await insertRestriction(ctx, { ...input, setBy: actorOf(ctx) });
  await recordAuditEvent(ctx, {
    action: 'people.visibility_restriction.set',
    subject: { kind: visibilityRestrictionKind, id: row.id, personId: row.personId },
    reason: input.reason,
    changes: [{ table: peopleVisibilityRestriction, id: row.id, fields: [peopleVisibilityRestriction.validFrom, peopleVisibilityRestriction.validTo, peopleVisibilityRestriction.reason] }],
  });
  await publish(ctx, visibilityRestrictionChanged, {
    subject: { kind: visibilityRestrictionKind, id: row.id },
    data: { restrictionId: row.id, personId: row.personId, change: 'set', validFrom: row.validFrom, validTo: row.validTo, liftedOn: null },
  });
  return row;
}

/** Sets a Visibility Restriction for a Person. */
export const setVisibilityRestriction = defineCommand('people.setVisibilityRestriction', async (ctx, input: SetRestrictionInput): Promise<RestrictionView> => {
  const today = directoryToday(ctx);
  if (!(await personExists(ctx, input.personId))) throw notFound('person');
  await authorizeRestriction(ctx, input.personId);
  const reason = input.reason.trim();
  if (reason === '') throw refuse('invalid_input', 'reason_required', ['reason']);
  const validFrom = input.validFrom ? LocalDate.parse(input.validFrom) : today;
  if (LocalDate.compare(validFrom, today) < 0) throw refuse('invalid_input', 'starts_in_past', ['validFrom']);
  const validTo = input.validTo ? LocalDate.parse(input.validTo) : null;
  if (validTo !== null && LocalDate.compare(validTo, validFrom) < 0) throw refuse('invalid_input', 'period_invalid', ['validTo']);
  if (await overlapsExisting(ctx, input.personId, { validFrom, validTo, liftedOn: null })) throw refuse('domain_rule_violated', 'restriction_overlaps');
  const row = await recordRestriction(ctx, { ...(input.id ? { id: input.id } : {}), personId: input.personId, reason, validFrom, validTo });
  return viewOf(row, today);
});

/** Lifts a Visibility Restriction from a day on (send `If-Match`). */
export const liftVisibilityRestriction = defineCommand('people.liftVisibilityRestriction', async (ctx, input: LiftRestrictionInput): Promise<RestrictionView> => {
  const today = directoryToday(ctx);
  const row = await findRestriction(ctx, input.restrictionId, { lock: true });
  if (!row) throw notFound('visibility_restriction');
  await authorizeRestriction(ctx, row.personId);
  ctx.expectVersion(row.version);
  const state = restrictionState({ validFrom: row.validFrom, validTo: row.validTo, liftedOn: row.liftedOn }, today);
  // A lift already recorded, even from a later day, is final: one decision per restriction.
  if (row.liftedOn !== null) throw refuse('domain_rule_violated', 'already_lifted');
  if (state === 'ended') throw refuse('domain_rule_violated', 'already_ended');
  const requested = input.on ? LocalDate.parse(input.on) : today;
  if (LocalDate.compare(requested, today) < 0) throw refuse('invalid_input', 'lift_in_past', ['on']);
  // A restriction that has not started yet is lifted from its first day: it never applies.
  const on = LocalDate.compare(requested, row.validFrom) < 0 ? row.validFrom : requested;
  const reason = input.reason?.trim() || null;
  const changed = await liftRestrictionRow(ctx, row, { on, reason, liftedBy: actorOf(ctx) });
  await recordAuditEvent(ctx, {
    action: 'people.visibility_restriction.lifted',
    subject: { kind: visibilityRestrictionKind, id: row.id, personId: row.personId },
    ...(reason ? { reason } : {}),
    changes: [{ table: peopleVisibilityRestriction, id: row.id, fields: [peopleVisibilityRestriction.liftedOn, peopleVisibilityRestriction.liftReason] }],
  });
  await publish(ctx, visibilityRestrictionChanged, {
    subject: { kind: visibilityRestrictionKind, id: row.id },
    data: { restrictionId: row.id, personId: row.personId, change: 'lifted', validFrom: changed.validFrom, validTo: changed.validTo, liftedOn: changed.liftedOn },
  });
  return viewOf(changed, today);
});

/** A Person's Visibility Restrictions, newest first, with their state today. */
export const visibilityRestrictions = defineQuery('people.visibilityRestrictions', async (ctx, input: { personId: Id }): Promise<{ readonly on: LocalDate; readonly items: readonly RestrictionView[] }> => {
  const today = directoryToday(ctx);
  const rows = await restrictionsOf(ctx, input.personId);
  return {
    on: today,
    items: rows.map(row => ({ ...row, state: restrictionState(row, today) })),
  };
});
