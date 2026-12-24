/**
 * Declared Time: an approved interval of work that had no punches (business travel, external work,
 * off-site training, a mandatory meeting), with a reason, evidence and a zone. It counts as worked,
 * is checked against rest like punched work, and appears on the statement and in the Brazilian file
 * as included marks with its reason.
 *
 * - `declareTime(ctx, { relationshipId, day, startsAt, endsAt, timeZone, reasonCode, note?, evidenceDocumentIds? })`:
 *   the worker or the manager asks; it goes to the line manager. A time specialist's declaration
 *   applies at once with its note as the reason.
 * - `withdrawDeclaredTime(ctx, { declaredTimeId })`: the requester withdraws it while it waits.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { cancelCase, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { applyDeclaredTime, auditSubjectOf } from './apply';
import { MAX_EVIDENCE } from './domain/requests';
import { declaredTimeKind } from './kinds';
import { DECLARED_TIME_TYPE } from './request-types';
import { checkReasons } from './requests';
import { worktimeDeclaredTime } from './schema';
import { actingAs, actorId, cleanText, refusal, relationshipSubject, touchDay } from './shared';
import { type DeclaredTimeView, declaredView } from './views';

/** The longest interval one declaration may cover. */
const LONGEST_SECONDS = 16 * 3600;

export interface DeclareTimeInput {
  readonly relationshipId: Id;
  readonly day: LocalDate;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: TimeZone;
  readonly reasonCode: string;
  readonly note?: string | null;
  readonly evidenceDocumentIds?: readonly string[];
}

export const declareTime = defineCommand('worktime.declareTime', async (ctx, input: DeclareTimeInput): Promise<DeclaredTimeView> => {
  const day = LocalDate.parse(input.day);
  const startsAt = Instant.parse(input.startsAt);
  const endsAt = Instant.parse(input.endsAt);
  const zone = TimeZone.parse(input.timeZone);
  const subject = await relationshipSubject(ctx, input.relationshipId);
  const origin = await actingAs(ctx, subject);
  const seconds = Instant.durationBetween(startsAt, endsAt).toSeconds();
  if (seconds <= 0) throw refusal('invalid_input', 'interval_reversed', 'endsAt');
  if (seconds > LONGEST_SECONDS) throw refusal('invalid_input', 'interval_too_long', 'endsAt');
  const startDay = Instant.inZone(startsAt, zone).date;
  if (LocalDate.compare(startDay, LocalDate.addDays(day, -1)) < 0 || LocalDate.compare(startDay, LocalDate.addDays(day, 1)) > 0) throw refusal('invalid_input', 'include_outside_day', 'startsAt');
  if (LocalDate.compare(day, subject.start) < 0 || (subject.end !== null && LocalDate.compare(day, subject.end) > 0)) throw refusal('invalid_input', 'day_outside_relationship', 'day');
  const note = cleanText(input.note, 'note');
  if (origin === 'hr' && note === null) throw refusal('invalid_input', 'reason_required', 'note');
  if ((input.evidenceDocumentIds?.length ?? 0) > MAX_EVIDENCE) throw refusal('invalid_input', 'too_much_evidence', 'evidenceDocumentIds');
  await checkReasons(ctx, subject.legalEntityId, day, [input.reasonCode]);

  const [row] = await ctx.tx.insert(worktimeDeclaredTime).values({
    id: newId(),
    organizationId: ctx.organization.id,
    personId: subject.personId,
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    operationalDay: day,
    startsAt,
    endsAt,
    timeZone: zone,
    reasonCode: input.reasonCode,
    note,
    evidenceDocumentIds: [...(input.evidenceDocumentIds ?? [])],
    state: 'requested',
    origin,
    requestedBy: actorId(ctx),
    requesterPersonId: await linkedPersonOf(ctx),
  }).returning();
  if (!row) throw new TypeError('The Declared Time was not inserted');
  await recordAuditEvent(ctx, {
    action: 'worktime.declared_time.requested',
    subject: auditSubjectOf(declaredTimeKind, row),
    ...(note ? { reason: note } : {}),
    changes: [{ table: worktimeDeclaredTime, id: row.id, fields: [worktimeDeclaredTime.startsAt, worktimeDeclaredTime.endsAt, { column: worktimeDeclaredTime.origin, to: origin }] }],
  });
  if (origin === 'hr') return declaredView(await applyDeclaredTime(ctx, row, { action: 'worktime.declared_time.applied_directly', reason: note }));
  const opened = await openCase(ctx, {
    requestType: DECLARED_TIME_TYPE,
    subject: { kind: declaredTimeKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    revision: String(row.version),
    facts: { origin, legal_entity: row.legalEntityId },
  });
  if (opened.status === 'not_coverable') throw refusal('domain_rule_violated', 'route_not_coverable');
  const [updated] = await ctx.tx.update(worktimeDeclaredTime).set({ approvalCaseId: opened.caseId })
    .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, row.id)))
    .returning();
  // A Declared Time that waits is a `pending_treatment` finding of its day until it is decided.
  await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day, cause: 'declared_time' });
  return declaredView(updated ?? row);
});

export const withdrawDeclaredTime = defineCommand('worktime.withdrawDeclaredTime', async (ctx, input: { declaredTimeId: Id }): Promise<DeclaredTimeView> => {
  const [row] = await ctx.tx.select().from(worktimeDeclaredTime)
    .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, input.declaredTimeId)))
    .for('update');
  if (!row) throw refusal('not_found', 'declared_not_found', 'declaredTimeId');
  ctx.expectVersion(row.version);
  const me = await linkedPersonOf(ctx);
  if (row.requestedBy !== actorId(ctx) && (me === null || me !== row.personId)) throw refusal('no_access', 'not_your_request');
  if (row.state !== 'requested') throw refusal('domain_rule_violated', 'request_not_open');
  const [updated] = await ctx.tx.update(worktimeDeclaredTime)
    .set({ state: 'withdrawn', decidedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, row.id)))
    .returning();
  if (row.approvalCaseId) {
    try {
      await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'withdrawn by the requester' });
    }
    catch (error) {
      if (!HuvelaError.is(error, 'domain_rule_violated')) throw error;
    }
  }
  await recordAuditEvent(ctx, {
    action: 'worktime.declared_time.withdrawn',
    subject: auditSubjectOf(declaredTimeKind, row),
    changes: [{ table: worktimeDeclaredTime, id: row.id, fields: [{ column: worktimeDeclaredTime.state, from: row.state, to: 'withdrawn' }] }],
  });
  await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'declared_time' });
  return declaredView(updated ?? row);
});
