/**
 * What the results group does when something it depends on changes: each reaction
 * writes dirty marks over the dependency window, and the `worktime.recompute` due work drains them.
 * Handlers may run more than once: a repeated mark only makes a recomputation that stores nothing
 * new.
 *
 * - `timeclock.punch.recorded.v1` and `timeclock.punch.attributed.v1`: the punch's relationship and
 *   local date (and, for a corrected attribution, the relationship it was taken from).
 * - `people.movement.applied.v1` carrying the Arrangement, status, contract terms or the work
 *   setting: the relationship's stored days from the effective date.
 * - `calendar.day.changed.v1`: an Organization day of a Legal Entity or one of its Establishments
 *   changed over a range; the Legal Entity's open days in it.
 * - `rules.resolution.changed.v1`: a Company Policy, Clause Version, Applicability Decision or
 *   individual agreement changed what a parameter resolves to, for a Legal Entity or one
 *   relationship; its open days in the range.
 * The subscriptions themselves are made from the group's `registration.ts`.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { OutboxEvent } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import { ARRANGEMENT_GROUP } from '../arrangements';
import { markDirty, markDirtyFor } from './dirty';
import { drainDirtyMarks } from './store';

/** The fact groups of a Movement whose change moves the expectation or the classification. */
const RELEVANT_GROUPS: readonly string[] = [ARRANGEMENT_GROUP, 'status', 'contract_terms', 'work_setting'];

export async function onPunch(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id | null; localDate: LocalDate }>): Promise<void> {
  if (!event.data.relationshipId) return;
  await markDirty(ctx, { relationshipId: event.data.relationshipId, legalEntityId: event.legalEntityId, from: event.data.localDate, to: event.data.localDate, cause: 'punch' });
}

export async function onAttribution(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id; previousRelationshipId: Id | null; localDate: LocalDate }>): Promise<void> {
  const date = event.data.localDate;
  await markDirty(ctx, { relationshipId: event.data.relationshipId, from: date, to: date, cause: 'attribution' });
  if (event.data.previousRelationshipId) await markDirty(ctx, { relationshipId: event.data.previousRelationshipId, from: date, to: date, cause: 'attribution' });
}

export async function onMovement(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id; legalEntityId: Id; effectiveDate: LocalDate; factGroups: readonly string[] }>): Promise<void> {
  if (!event.data.factGroups.some(group => RELEVANT_GROUPS.includes(group))) return;
  const cause = event.data.factGroups.includes(ARRANGEMENT_GROUP) ? 'arrangement' : 'movement';
  // Open-ended from the effective date: only the days already stored need recomputing.
  await markDirtyFor(ctx, { subjectId: event.data.relationshipId, from: event.data.effectiveDate, to: null, cause });
}

export async function onCalendarDay(ctx: CommandContext, event: OutboxEvent<{ legalEntityId: Id; from: LocalDate; to: LocalDate }>): Promise<void> {
  await markDirtyFor(ctx, { subjectId: event.data.legalEntityId, from: event.data.from, to: event.data.to, cause: 'calendar' });
}

export async function onResolution(ctx: CommandContext, event: OutboxEvent<{ subjectId: Id; from: LocalDate; to: LocalDate | null }>): Promise<void> {
  await markDirtyFor(ctx, { subjectId: event.data.subjectId, from: event.data.from, to: event.data.to, cause: 'rules' });
}

/** The `worktime.recompute` due work. */
export async function onRecompute(ctx: CommandContext, work: { readonly payload: { readonly legalEntityId: string } }): Promise<void> {
  await drainDirtyMarks(ctx, work.payload.legalEntityId as Id);
}
