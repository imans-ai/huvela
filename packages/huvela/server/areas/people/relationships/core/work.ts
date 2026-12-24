/**
 * The group's due work (ADR 0012). The scheduler names kinds `<module>.<name>` without underscores,
 * so the session log's `people.start_unconfirmed` and `people.term_ending` are
 * `people.startUnconfirmed` and `people.termEnding`.
 *
 * - `people.startUnconfirmed`: due on the start date of a draft; when it runs and the relationship
 *   is still a draft, the start is overdue and the fact is recorded. Cancelled when the draft is
 *   confirmed or cancelled.
 * - `people.termEnding`: due the lead time before a watched end (trial, fixed term, internship,
 *   apprenticeship); when it runs and the terms still end then, the fact is recorded. It never ends
 *   a relationship by itself.
 *
 * Both conditions are also computed at read time (the worklists "unconfirmed starts" and "terms
 * ending"), so a stalled tick still shows them. The handlers re-read state and are idempotent.
 */
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, type TimeZone } from '../../../../kernel/time';
import { relationshipKind } from './kinds';
import { findRelationship } from './rows';
import { contractTermsTimeline } from './timelines';

export const startUnconfirmedWork = defineWorkKind('people.startUnconfirmed', z.object({ relationshipId: Id.schema }));
export const termEndingWork = defineWorkKind('people.termEnding', z.object({ relationshipId: Id.schema, plannedEnd: LocalDate.schema }));

const startKey = (relationshipId: Id) => `start-unconfirmed:${relationshipId}`;
const termKey = (relationshipId: Id) => `term-ending:${relationshipId}`;

/** Schedules the overdue-start check for a draft, on its start date in the Legal Entity's zone. */
export async function watchStart(ctx: CommandContext, input: { relationshipId: Id; start: LocalDate; timeZone: TimeZone }): Promise<void> {
  await schedule(ctx, startUnconfirmedWork, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    key: startKey(input.relationshipId),
    due: { date: input.start, timeZone: input.timeZone },
    payload: { relationshipId: input.relationshipId },
  });
}

export async function stopWatchingStart(ctx: CommandContext, relationshipId: Id): Promise<void> {
  await cancel(ctx, startUnconfirmedWork, { key: startKey(relationshipId) });
}

/** Schedules (or moves) the term-ending notice; without a watched end, cancels it. */
export async function watchTerm(ctx: CommandContext, input: { relationshipId: Id; plannedEnd: LocalDate | null; leadDays: number; timeZone: TimeZone }): Promise<void> {
  if (input.plannedEnd === null) {
    await cancel(ctx, termEndingWork, { key: termKey(input.relationshipId) });
    return;
  }
  await schedule(ctx, termEndingWork, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    key: termKey(input.relationshipId),
    due: { date: LocalDate.addDays(input.plannedEnd, -input.leadDays), timeZone: input.timeZone },
    payload: { relationshipId: input.relationshipId, plannedEnd: input.plannedEnd },
  });
}

export async function stopWatchingTerm(ctx: CommandContext, relationshipId: Id): Promise<void> {
  await cancel(ctx, termEndingWork, { key: termKey(relationshipId) });
}

export async function onStartUnconfirmed(ctx: CommandContext, work: DueWork<{ relationshipId: Id }>): Promise<void> {
  const row = await findRelationship(ctx, work.payload.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'draft') return;
  await recordAuditEvent(ctx, {
    action: 'people.relationship.start_unconfirmed',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
}

export async function onTermEnding(ctx: CommandContext, work: DueWork<{ relationshipId: Id; plannedEnd: LocalDate }>): Promise<void> {
  const row = await findRelationship(ctx, work.payload.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'confirmed' || row.endDate !== null) return;
  const terms = await contractTermsTimeline.at(ctx, { subjectId: row.id, date: work.payload.plannedEnd });
  if (terms.state !== 'known' || terms.value.plannedEnd !== work.payload.plannedEnd) return;
  await recordAuditEvent(ctx, {
    action: 'people.contract_terms.term_ending',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
}
