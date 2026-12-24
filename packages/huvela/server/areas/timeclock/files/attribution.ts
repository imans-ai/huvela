/**
 * The attribution inbox: imported marks whose worker identifier no relationship matched, and the
 * decision that attributes them. The journal row is never touched (ADR 0041): an attribution is a
 * row beside it, and the latest per mark wins.
 *
 * - `attributionInbox(ctx, { recorderId? })`: the marks waiting, one entry per Recorder and worker
 *   identifier (a plant clock writes the same CPF on every mark of a worker), with how many marks,
 *   their first and last dates and why they wait. Host Permission `huvela.timeclock.manage`: the
 *   marks belong to no known Person yet.
 * - `attributePunch(ctx, { journalId, relationshipId, reason })`: says that the identifier of this
 *   mark, on this Recorder, is that relationship. Every mark of the same identifier and Recorder in
 *   the same state (waiting, or attributed to the same relationship when correcting) whose date is in
 *   the relationship's dates is attributed, in the relationship's legal zone, and the decision is kept
 *   as an enrolment, so the next file of that Recorder matches the identifier by itself. A write
 *   about the relationship: the access module must allow `huvela.timeclock.manage` over it.
 * - `attributedMarks(ctx, { relationshipIds, from, to })` (internal to the area): the attributed
 *   marks of relationships by local date, for the journal's `punches` read.
 */
import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { reportWrite } from '../../../kernel/periods';
import { isDemoOrganization } from '../../../kernel/seeding';
import { Instant, LocalDate, type LocalTime, type TimeZone } from '../../../kernel/time';
import { journalEntryKind } from '../journal/kinds';
import { legalPlace } from '../journal/punch';
import { punchStream } from '../journal/events';
import { timeclockJournal } from '../journal/schema';
import { findRecorder } from '../recorders/recorders';
import { timeclockRecorder } from '../recorders/schema';
import { punchAttributed } from './events';
import { timeclockPunchAttribution, timeclockRecorderEnrolment } from './schema';

const ERRORS = 'huvela.timeclock.files.errors';

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null = null): HuvelaError {
  const i18nKey = `${ERRORS}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    message: `timeclock attribution: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

type AttributionRow = typeof timeclockPunchAttribution.$inferSelect;

/** The latest attribution of each mark, by journal id. */
async function latestAttributions(ctx: OperationContext, journalIds: readonly Id[]): Promise<Map<Id, AttributionRow>> {
  const latest = new Map<Id, AttributionRow>();
  if (journalIds.length === 0) return latest;
  const rows = await ctx.tx.select().from(timeclockPunchAttribution)
    .where(and(eq(timeclockPunchAttribution.organizationId, ctx.organization.id), inArray(timeclockPunchAttribution.journalId, [...new Set(journalIds)])))
    .orderBy(asc(timeclockPunchAttribution.attributedAt), asc(timeclockPunchAttribution.createdAt));
  for (const row of rows) latest.set(row.journalId, row);
  return latest;
}

/** The imported marks of a Recorder that no relationship matched at import, oldest first. */
async function unmatchedMarks(ctx: OperationContext, filter: { recorderId?: Id; worker?: { scheme: string; value: string } }) {
  return ctx.tx.select({
    id: timeclockJournal.id,
    recorderId: timeclockJournal.recorderId,
    sequence: timeclockJournal.sequence,
    punchedAt: timeclockJournal.punchedAt,
    localDate: timeclockJournal.localDate,
    workerScheme: timeclockJournal.workerScheme,
    workerValue: timeclockJournal.workerValue,
    legalEntityId: timeclockJournal.legalEntityId,
  }).from(timeclockJournal).where(and(
    eq(timeclockJournal.organizationId, ctx.organization.id),
    eq(timeclockJournal.kind, 'punch'),
    eq(timeclockJournal.transport, 'import'),
    isNull(timeclockJournal.relationshipId),
    filter.recorderId ? eq(timeclockJournal.recorderId, filter.recorderId) : undefined,
    filter.worker ? eq(timeclockJournal.workerScheme, filter.worker.scheme) : undefined,
    filter.worker ? eq(timeclockJournal.workerValue, filter.worker.value) : undefined,
  )).orderBy(asc(timeclockJournal.recorderId), asc(timeclockJournal.sequence));
}

// ---------------------------------------------------------------------------------------------
// The inbox

/** Why marks wait: nobody decided who the identifier is, or the decision does not reach their dates. */
export type WaitingReason = 'unknown_identifier' | 'outside_enrolment';

export interface AttributionInboxItem {
  /** A mark of the group, to pass to `attributePunch`. */
  readonly journalId: Id;
  readonly recorder: { readonly id: Id; readonly name: string; readonly legalEntityId: Id; readonly establishmentId: Id | null };
  readonly worker: { readonly scheme: string; readonly value: string };
  readonly marks: number;
  readonly firstAt: Instant;
  readonly lastAt: Instant;
  readonly firstDate: LocalDate;
  readonly lastDate: LocalDate;
  readonly reason: WaitingReason;
}

export interface AttributionInbox {
  readonly items: readonly AttributionInboxItem[];
  /** Marks waiting in every group, including those past `limit`. */
  readonly waiting: number;
}

/** The marks waiting for an attribution, one entry per Recorder and worker identifier, the most marks first. */
export const attributionInbox = defineQuery('timeclock.attributionInbox', async (ctx, input: { recorderId?: Id; limit?: number }): Promise<AttributionInbox> => {
  const marks = await unmatchedMarks(ctx, input.recorderId ? { recorderId: input.recorderId } : {});
  const attributed = await latestAttributions(ctx, marks.map(mark => mark.id));
  const waiting = marks.filter(mark => !attributed.has(mark.id) && mark.punchedAt !== null && mark.localDate !== null && mark.workerScheme !== null && mark.workerValue !== null);
  const groups = new Map<string, typeof waiting>();
  for (const mark of waiting) {
    const key = `${mark.recorderId}|${mark.workerScheme}|${mark.workerValue}`;
    const group = groups.get(key) ?? [];
    group.push(mark);
    groups.set(key, group);
  }
  const recorderIds = [...new Set(waiting.map(mark => mark.recorderId))];
  const recorders = recorderIds.length === 0
    ? []
    : await ctx.tx.select().from(timeclockRecorder).where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), inArray(timeclockRecorder.id, recorderIds)));
  const enrolments = recorderIds.length === 0
    ? []
    : await ctx.tx.select({ recorderId: timeclockRecorderEnrolment.recorderId, scheme: timeclockRecorderEnrolment.workerScheme, value: timeclockRecorderEnrolment.workerValue })
        .from(timeclockRecorderEnrolment)
        .where(and(eq(timeclockRecorderEnrolment.organizationId, ctx.organization.id), inArray(timeclockRecorderEnrolment.recorderId, recorderIds)));
  const known = new Set(enrolments.map(item => `${item.recorderId}|${item.scheme}|${item.value}`));
  const items: AttributionInboxItem[] = [];
  for (const [key, group] of groups) {
    const head = group[0]!;
    const tail = group.at(-1)!;
    const recorder = recorders.find(item => item.id === head.recorderId);
    if (!recorder) continue;
    items.push({
      journalId: head.id,
      recorder: { id: recorder.id, name: recorder.name, legalEntityId: recorder.legalEntityId, establishmentId: recorder.establishmentId },
      worker: { scheme: head.workerScheme!, value: head.workerValue! },
      marks: group.length,
      firstAt: head.punchedAt!,
      lastAt: tail.punchedAt!,
      firstDate: head.localDate!,
      lastDate: tail.localDate!,
      reason: known.has(key) ? 'outside_enrolment' : 'unknown_identifier',
    });
  }
  items.sort((a, b) => b.marks - a.marks || Instant.compare(a.firstAt, b.firstAt));
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
  return { items: items.slice(0, limit), waiting: waiting.length };
});

// ---------------------------------------------------------------------------------------------
// The decision

export interface AttributePunchInput {
  readonly journalId: Id;
  readonly relationshipId: Id;
  readonly reason: string;
}

export interface Attribution {
  readonly enrolment: {
    readonly id: Id;
    readonly recorderId: Id;
    readonly worker: { readonly scheme: string; readonly value: string };
    readonly relationshipId: Id;
    readonly fromDate: LocalDate;
  };
  /** Marks attributed by this decision, the one named among them. */
  readonly attributed: number;
  /** Marks of the same identifier left waiting because their dates are outside the relationship's. */
  readonly leftOut: number;
}

/** Attributes an imported mark, and every mark of the same identifier on the same Recorder, to a relationship. */
export const attributePunch = defineCommand('timeclock.attributePunch', async (ctx, input: AttributePunchInput): Promise<Attribution> => attribute(ctx, input, { authorise: true }));

/**
 * The demo's attributions: the same decision as `attributePunch`, taken for the story's past by
 * nobody in particular, so without a Grant. Refused outside a demo Organization: in production
 * every attribution is a person's write about the relationship.
 */
export const seedDemoAttributions = defineCommand('timeclock.seedDemoAttributions', async (ctx, input: { decisions: readonly AttributePunchInput[] }): Promise<{ readonly attributed: number }> => {
  if (!(await isDemoOrganization(ctx))) throw refuse('domain_rule_violated', 'demo_only');
  let attributed = 0;
  for (const decision of input.decisions) attributed += (await attribute(ctx, decision, { authorise: false })).attributed;
  return { attributed };
});

async function attribute(ctx: CommandContext, input: AttributePunchInput, options: { authorise: boolean }): Promise<Attribution> {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason === '' || reason.length > 2000) throw refuse('invalid_input', 'reason_required', 'reason');
  const [mark] = await ctx.tx.select().from(timeclockJournal)
    .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.id, input.journalId)));
  if (!mark) throw new HuvelaError('not_found', { params: { subject: 'timeclock_journal_entry' }, message: 'timeclock: no such mark' });
  if (mark.kind !== 'punch' || mark.transport !== 'import' || mark.relationshipId !== null || mark.workerScheme === null || mark.workerValue === null || mark.punchedAt === null) {
    throw refuse('domain_rule_violated', 'not_attributable', 'journalId');
  }
  const recorder = await findRecorder(ctx, mark.recorderId);
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (facts === null) throw new HuvelaError('not_found', { params: { subject: 'employment_relationship' }, message: 'timeclock: no such relationship' });
  if (facts.legalEntityId !== recorder.legalEntityId) throw refuse('domain_rule_violated', 'relationship_of_another_legal_entity', 'relationshipId');
  if (options.authorise) {
    await authorize(ctx, {
      capability: 'huvela.timeclock.manage',
      subject: { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId },
      classes: ['time'],
    });
  }

  const worker = { scheme: mark.workerScheme, value: mark.workerValue };
  const group = await unmatchedMarks(ctx, { recorderId: recorder.id, worker });
  const current = await latestAttributions(ctx, group.map(item => item.id));
  const from = current.get(mark.id)?.relationshipId ?? null;
  if (from === facts.relationshipId) throw refuse('domain_rule_violated', 'already_attributed', 'relationshipId');
  const same = group.filter(item => (current.get(item.id)?.relationshipId ?? null) === from && item.localDate !== null && item.punchedAt !== null);
  const inDates = same.filter(item => item.localDate! >= facts.start && (facts.end === null || item.localDate! <= facts.end));
  if (!inDates.some(item => item.id === mark.id)) throw refuse('domain_rule_violated', 'outside_relationship_dates', 'relationshipId');

  const now = ctx.clock.now();
  const [enrolment] = await ctx.tx.insert(timeclockRecorderEnrolment).values({
    organizationId: ctx.organization.id,
    recorderId: recorder.id,
    workerScheme: worker.scheme,
    workerValue: worker.value,
    relationshipId: facts.relationshipId,
    personId: facts.personId,
    legalEntityId: facts.legalEntityId,
    fromDate: inDates.reduce((earliest, item) => (item.localDate! < earliest ? item.localDate! : earliest), inDates[0]!.localDate!),
    reason,
    decidedAt: now,
    decidedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
  }).returning();
  let firstAttribution: Id | null = null;
  for (const item of inDates) {
    const place = await legalPlace(ctx, { relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId, at: item.punchedAt! });
    const local = Instant.inZone(item.punchedAt!, place.zone);
    const [row] = await ctx.tx.insert(timeclockPunchAttribution).values({
      organizationId: ctx.organization.id,
      journalId: item.id,
      recorderId: recorder.id,
      enrolmentId: enrolment!.id,
      relationshipId: facts.relationshipId,
      personId: facts.personId,
      legalEntityId: facts.legalEntityId,
      timeZone: place.zone,
      offsetSeconds: local.offsetSeconds,
      localDate: local.date,
      localTime: local.time,
      attributedAt: now,
    }).returning({ id: timeclockPunchAttribution.id });
    firstAttribution ??= row!.id;
    await reportAttribution(ctx, { journalId: item.id, recorderId: recorder.id, legalEntityId: facts.legalEntityId, relationshipId: facts.relationshipId, previous: from === null ? null : current.get(item.id) ?? null, localDate: local.date });
  }
  await recordAuditEvent(ctx, {
    action: 'timeclock.punch.attributed',
    subject: { kind: journalEntryKind, id: mark.id, legalEntityId: facts.legalEntityId, personId: facts.personId, employmentRelationshipId: facts.relationshipId },
    changes: [
      { table: timeclockRecorderEnrolment, id: enrolment!.id, fields: [timeclockRecorderEnrolment.relationshipId, timeclockRecorderEnrolment.fromDate] },
      ...(firstAttribution === null ? [] : [{ table: timeclockPunchAttribution, id: firstAttribution, fields: [{ column: timeclockPunchAttribution.relationshipId, from, to: facts.relationshipId }] }]),
    ],
    reason,
  });
  return {
    enrolment: { id: enrolment!.id, recorderId: recorder.id, worker, relationshipId: facts.relationshipId, fromDate: enrolment!.fromDate },
    attributed: inDates.length,
    leftOut: same.length - inDates.length,
  };
}

/** The Period Impacts and the event of one attributed mark, for the new relationship and, when correcting, the one it leaves. */
async function reportAttribution(ctx: CommandContext, input: {
  journalId: Id;
  recorderId: Id;
  legalEntityId: Id;
  relationshipId: Id;
  previous: AttributionRow | null;
  localDate: LocalDate;
}): Promise<void> {
  const touched = [{ subjectId: input.relationshipId, date: input.localDate }];
  if (input.previous) touched.push({ subjectId: input.previous.relationshipId, date: input.previous.localDate });
  for (const item of touched) {
    await reportWrite(ctx, { stream: punchStream.name, subjectId: item.subjectId, from: item.date, to: LocalDate.addDays(item.date, 1), cause: { kind: 'punch', id: input.journalId } });
  }
  await publish(ctx, punchAttributed, {
    subject: { kind: journalEntryKind, id: input.journalId },
    legalEntityId: input.legalEntityId,
    occurredAt: ctx.clock.now(),
    data: { journalId: input.journalId, recorderId: input.recorderId, relationshipId: input.relationshipId, previousRelationshipId: input.previous?.relationshipId ?? null, localDate: input.localDate },
  });
}

// ---------------------------------------------------------------------------------------------
// The journal's read

/** An attributed mark as the journal's `punches` read gives it. */
export interface AttributedMark {
  readonly journalId: Id;
  readonly relationshipId: Id;
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timeZone: TimeZone;
}

/** The marks currently attributed to the relationships whose local date in their zone is in `[from, to]`. */
export async function attributedMarks(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<AttributedMark[]> {
  if (input.relationshipIds.length === 0) return [];
  const candidates = await ctx.tx.select({ journalId: timeclockPunchAttribution.journalId }).from(timeclockPunchAttribution).where(and(
    eq(timeclockPunchAttribution.organizationId, ctx.organization.id),
    inArray(timeclockPunchAttribution.relationshipId, [...new Set(input.relationshipIds)]),
    gte(timeclockPunchAttribution.localDate, input.from),
    lte(timeclockPunchAttribution.localDate, input.to),
  ));
  const latest = await latestAttributions(ctx, candidates.map(row => row.journalId));
  const wanted = new Set(input.relationshipIds);
  return [...latest.values()]
    .filter(row => wanted.has(row.relationshipId) && row.localDate >= input.from && row.localDate <= input.to)
    .map(row => ({ journalId: row.journalId, relationshipId: row.relationshipId, localDate: row.localDate, localTime: row.localTime, timeZone: row.timeZone }));
}
