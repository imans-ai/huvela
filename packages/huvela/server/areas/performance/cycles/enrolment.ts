/**
 * Anchored enrolment of Review Programmes. Internal to the area: the `templates` group calls
 * `sweepProgramme` when a programme becomes active, the composition file calls the reactions and
 * the due-work handlers.
 *
 * - `sweepProgramme`: every relationship the programme's rule takes in today (and every one it has
 *   enrolled), reconciled with its anchor; then the programme's past cycles whose reviews all ended
 *   are closed, and the sweep is scheduled again for the next day (`performance.programmeSweep`),
 *   while the programme is active, so anniversaries and trial terms recorded late are enrolled.
 * - `syncRelationshipEnrolment`: one relationship against every active programme, when it is
 *   confirmed or a Movement is applied to it (a trial extension, a corrected admission).
 * - Reconciling one relationship (`./domain/anchors.ts`, `reconcile`): an occurrence not enrolled
 *   joins the programme's cycle for its anchor month (created on demand) as a `pending` review that
 *   pins the template version in force and carries its own stage dates; a moved occurrence re-dates
 *   a pending review (into another month's cycle if need be) and flags a started one
 *   `anchor_moved`. Nothing is enrolled whose release window has closed, before the programme's
 *   minimum days since admission, after the relationship's end, or twice in one cycle.
 * - `openEnrolledReview` (due work `performance.reviewOpens`, or at once when the day has come):
 *   pins the Job, unit, Establishment, Reviewing Manager (`managerOf` on that day, whatever its
 *   source) and competency profile, and opens the forms and raters. A relationship that ended by
 *   then cancels the review.
 * - `cancelPendingOf`: a cancelled relationship's pending reviews are cancelled.
 *
 * A programme's review never decides a trial term and never creates a Movement.
 */
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { type EmploymentFacts, people, relationshipFacts, relationshipMatches } from '../../../kernel/people-port';
import { cancel, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { openPendingReview } from '../reviews/opening';
import { actorLabel, cycleKind, programmeKind, reviewKind } from '../templates/common';
import { type ProgrammeEligibility, enrols } from '../templates/domain/programme';
import { offeredPreset } from '../templates/presets';
import { performanceReviewProgramme, performanceTemplate } from '../templates/schema';
import { findTemplateVersion } from '../templates/templates';
import { known, pinnedProfile } from './cycles';
import { type AnchorOccurrence, type EnrolledOccurrence, anchorMonth, monthBounds, reconcile, stageDates } from './domain/anchors';
import { reviewAnchor } from './ports';
import { type ReviewFlag, type ReviewState, performanceCycle, performanceReview } from './schema';

/** The day a pending review opens. */
export const reviewOpensWork = defineWorkKind('performance.reviewOpens', z.object({ reviewId: Id.schema }));
/** The daily enrolment sweep of an active programme. */
export const programmeSweepWork = defineWorkKind('performance.programmeSweep', z.object({ programmeId: Id.schema }));

type ProgrammeRow = typeof performanceReviewProgramme.$inferSelect;
type ReviewRow = typeof performanceReview.$inferSelect;

const TERMINAL: readonly ReviewState[] = ['released', 'interrupted', 'cancelled'];

const statusOf = (state: ReviewState): EnrolledOccurrence['status'] => (state === 'pending' ? 'pending' : TERMINAL.includes(state) ? 'done' : 'started');

/** The time zones of the Organization's Legal Entities, and the first one for the Organization's own day. */
async function zones(ctx: CommandContext): Promise<{ readonly of: (legalEntityId: Id) => TimeZone; readonly organization: TimeZone }> {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const byId = new Map(entities.map(entity => [entity.id, entity.timeZone]));
  const organization = entities[0]?.timeZone ?? TimeZone.utc;
  return { of: (legalEntityId: Id) => byId.get(legalEntityId) ?? organization, organization };
}

type Zones = Awaited<ReturnType<typeof zones>>;

async function programmeRow(ctx: CommandContext, programmeId: Id): Promise<ProgrammeRow | null> {
  const [row] = await ctx.tx.select().from(performanceReviewProgramme)
    .where(and(eq(performanceReviewProgramme.organizationId, ctx.organization.id), eq(performanceReviewProgramme.id, programmeId)));
  return row ?? null;
}

async function lockedReview(ctx: CommandContext, reviewId: Id): Promise<ReviewRow | null> {
  const [row] = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, reviewId)))
    .for('update');
  return row ?? null;
}

const reviewSubject = (row: Pick<ReviewRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: reviewKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId,
});

// ---------------------------------------------------------------------------------------------
// The programme's cycle for an anchor month

async function cycleFor(ctx: CommandContext, programme: ProgrammeRow, month: string, templateVersionId: Id, zone: TimeZone): Promise<Id> {
  const [existing] = await ctx.tx.select({ id: performanceCycle.id }).from(performanceCycle)
    .where(and(eq(performanceCycle.organizationId, ctx.organization.id), eq(performanceCycle.programmeId, programme.id), eq(performanceCycle.anchorMonth, month)));
  if (existing) return existing.id;
  const { from, to } = monthBounds(month);
  const now = ctx.clock.now();
  const eligibility = programme.eligibility;
  const [created] = await ctx.tx.insert(performanceCycle).values({
    organizationId: ctx.organization.id,
    name: `${programme.name} · ${month}`,
    origin: 'programme',
    templateVersionId,
    periodFrom: from,
    periodTo: to,
    referenceDate: from,
    // The latest stage dates of the month; each review carries its own.
    schedule: stageDates(to, programme.offsets).schedule,
    timeZone: zone,
    eligibility: { predicates: eligibility.predicates, admittedOnOrBefore: null, include: eligibility.include, exclude: eligibility.exclude },
    state: 'running',
    launchedAt: now,
    launchedBy: actorLabel(ctx),
    programmeId: programme.id,
    anchorMonth: month,
    updatedAt: now,
  }).returning({ id: performanceCycle.id });
  await recordAuditEvent(ctx, {
    action: 'performance.cycle.created',
    subject: { kind: cycleKind, id: created!.id },
    changes: [{ table: performanceCycle, id: created!.id, fields: [{ column: performanceCycle.origin, to: 'programme' }, { column: performanceCycle.anchorMonth, to: month }] }],
  });
  return created!.id;
}

/** Closes the programme's cycles of months that ended once every review in them ended. */
async function closeEndedCycles(ctx: CommandContext, programme: ProgrammeRow, on: LocalDate): Promise<void> {
  const running = await ctx.tx.select({ id: performanceCycle.id, periodTo: performanceCycle.periodTo }).from(performanceCycle)
    .where(and(
      eq(performanceCycle.organizationId, ctx.organization.id),
      eq(performanceCycle.programmeId, programme.id),
      eq(performanceCycle.state, 'running'),
      lt(performanceCycle.periodTo, on),
    ));
  for (const cycle of running) {
    const [open] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(performanceReview)
      .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, cycle.id), sql`${performanceReview.state} not in ('released', 'interrupted', 'cancelled')`));
    if ((open?.count ?? 0) > 0) continue;
    await ctx.tx.update(performanceCycle)
      .set({ state: 'closed', updatedAt: ctx.clock.now(), version: sql`${performanceCycle.version} + 1` })
      .where(eq(performanceCycle.id, cycle.id));
    await recordAuditEvent(ctx, {
      action: 'performance.cycle.closed',
      subject: { kind: cycleKind, id: cycle.id },
      changes: [{ table: performanceCycle, id: cycle.id, fields: [{ column: performanceCycle.state, from: 'running', to: 'closed' }] }],
    });
  }
}

// ---------------------------------------------------------------------------------------------
// One relationship

interface Programme {
  readonly row: ProgrammeRow;
  /** The template version in force, or `null` while none is published or a preset's guard refuses it. */
  readonly versionId: Id | null;
}

async function loadProgramme(ctx: CommandContext, row: ProgrammeRow): Promise<Programme> {
  const [template] = await ctx.tx.select({ currentVersionId: performanceTemplate.currentVersionId }).from(performanceTemplate)
    .where(and(eq(performanceTemplate.organizationId, ctx.organization.id), eq(performanceTemplate.id, row.templateId)));
  const versionId = template?.currentVersionId ?? null;
  if (versionId === null) return { row, versionId: null };
  if (row.preset) {
    const preset = await offeredPreset(ctx, row.preset);
    const version = await findTemplateVersion(ctx, versionId);
    if (!preset || (preset.managerOnly && version.definition.relations.some(relation => relation !== 'manager'))) return { row, versionId: null };
  }
  return { row, versionId };
}

/** Whether the rule takes the relationship in on a date: an exclusion, an inclusion, else every predicate. */
async function eligible(ctx: CommandContext, rule: ProgrammeEligibility, employment: EmploymentFacts, on: LocalDate): Promise<readonly string[] | null> {
  if (rule.exclude.includes(employment.relationshipId)) return null;
  if (rule.include.includes(employment.relationshipId)) return ['included'];
  const predicates = rule.predicates;
  const [facts] = await relationshipFacts(ctx, { on, relationshipIds: [employment.relationshipId] });
  if (!facts || !relationshipMatches(predicates, facts, on)) return null;
  return predicates.map(predicate => predicate.kind);
}

async function enrol(ctx: CommandContext, input: {
  readonly programme: Programme;
  readonly employment: EmploymentFacts;
  readonly occurrence: AnchorOccurrence;
  readonly matched: readonly string[];
  readonly zone: TimeZone;
  readonly today: LocalDate;
}): Promise<void> {
  const { programme, employment, occurrence } = input;
  if (programme.versionId === null) return;
  const cycleId = await cycleFor(ctx, programme.row, anchorMonth(occurrence.date), programme.versionId, input.zone);
  const [taken] = await ctx.tx.select({ id: performanceReview.id }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, cycleId), eq(performanceReview.relationshipId, employment.relationshipId)));
  // The same relationship is never twice in one cycle.
  if (taken) return;
  const { opensOn, schedule: stages } = stageDates(occurrence.date, programme.row.offsets);
  const id = newId();
  await ctx.tx.insert(performanceReview).values({
    id,
    organizationId: ctx.organization.id,
    cycleId,
    relationshipId: employment.relationshipId,
    personId: employment.personId,
    legalEntityId: employment.legalEntityId,
    eligibility: input.matched,
    state: 'pending',
    flags: [],
    programmeId: programme.row.id,
    templateVersionId: programme.versionId,
    schedule: stages,
    anchorKey: occurrence.key,
    anchorDate: occurrence.date,
    opensOn,
    updatedAt: ctx.clock.now(),
  });
  await recordAuditEvent(ctx, {
    action: 'performance.review.enrolled',
    subject: reviewSubject({ id, ...employment }),
    changes: [{ table: performanceReview, id, fields: [{ column: performanceReview.state, to: 'pending' }, { column: performanceReview.anchorDate, to: occurrence.date }, { column: performanceReview.anchorKey, to: occurrence.key }] }],
  });
  await openOnItsDay(ctx, id, opensOn, input.zone, input.today);
}

async function openOnItsDay(ctx: CommandContext, reviewId: Id, opensOn: LocalDate, zone: TimeZone, on: LocalDate): Promise<void> {
  if (opensOn <= on) {
    await cancel(ctx, reviewOpensWork, { key: `review-opens:${reviewId}` });
    await openEnrolledReview(ctx, reviewId);
    return;
  }
  await schedule(ctx, reviewOpensWork, { subject: { kind: reviewKind, id: reviewId }, key: `review-opens:${reviewId}`, due: { date: opensOn, timeZone: zone }, payload: { reviewId } });
}

async function redate(ctx: CommandContext, programme: Programme, row: ReviewRow, occurrence: AnchorOccurrence, zone: TimeZone, on: LocalDate): Promise<void> {
  const versionId = row.templateVersionId ?? programme.versionId;
  if (versionId === null) return;
  const cycleId = await cycleFor(ctx, programme.row, anchorMonth(occurrence.date), versionId, zone);
  if (cycleId !== row.cycleId) {
    const [taken] = await ctx.tx.select({ id: performanceReview.id }).from(performanceReview)
      .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, cycleId), eq(performanceReview.relationshipId, row.relationshipId)));
    if (taken) return;
  }
  const { opensOn, schedule: stages } = stageDates(occurrence.date, programme.row.offsets);
  await ctx.tx.update(performanceReview)
    .set({ cycleId, anchorKey: occurrence.key, anchorDate: occurrence.date, schedule: stages, opensOn, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(performanceReview.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'performance.review.redated',
    subject: reviewSubject(row),
    changes: [{ table: performanceReview, id: row.id, fields: [{ column: performanceReview.anchorDate, from: row.anchorDate, to: occurrence.date }, { column: performanceReview.anchorKey, from: row.anchorKey, to: occurrence.key }] }],
  });
  await openOnItsDay(ctx, row.id, opensOn, zone, on);
}

async function flagMoved(ctx: CommandContext, row: ReviewRow): Promise<void> {
  if (row.flags.includes('anchor_moved')) return;
  const flags: ReviewFlag[] = [...row.flags, 'anchor_moved'];
  await ctx.tx.update(performanceReview).set({ flags, updatedAt: ctx.clock.now(), version: row.version + 1 }).where(eq(performanceReview.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'performance.review.flagged',
    subject: reviewSubject(row),
    changes: [{ table: performanceReview, id: row.id, fields: [{ column: performanceReview.flags, to: flags.join(',') }] }],
  });
}

/** Reconciles one relationship with one active programme. */
async function syncOne(ctx: CommandContext, programme: Programme, relationshipId: Id, zoneOf: Zones): Promise<void> {
  const anchor = reviewAnchor(programme.row.anchor);
  if (!anchor) return;
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return;
  const zone = zoneOf.of(employment.legalEntityId);
  const on = today(ctx.clock, zone);
  if (employment.end !== null && employment.end < on) return;
  const matched = await eligible(ctx, programme.row.eligibility, employment, LocalDate.max(on, employment.start));
  if (matched === null) return;
  const found = await anchor.occurrences(ctx, { relationshipId, start: employment.start, today: on, parameters: programme.row.anchorParameters });
  if (found === 'unknown') return;
  const current = found.filter(occurrence => employment.end === null || occurrence.date <= employment.end);
  const rows = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.programmeId, programme.row.id), eq(performanceReview.relationshipId, relationshipId)))
    .for('update');
  const minimum = programme.row.eligibility.minDaysSinceAdmission;
  const plan = reconcile({
    enrolled: rows.flatMap(row => (row.anchorKey && row.anchorDate ? [{ reviewId: row.id, key: row.anchorKey, date: row.anchorDate, status: statusOf(row.state) }] : [])),
    current,
    followsMoves: anchor.followsMoves,
    offsets: programme.row.offsets,
    today: on,
    canEnrol: occurrence => minimum === null || LocalDate.daysBetween(employment.start, occurrence.date) >= minimum,
  });
  const byId = new Map(rows.map(row => [row.id as string, row]));
  for (const entry of plan.redate) {
    const row = byId.get(entry.reviewId);
    if (row) await redate(ctx, programme, row, entry.occurrence, zone, on);
  }
  for (const reviewId of plan.flag) {
    const row = byId.get(reviewId);
    if (row) await flagMoved(ctx, row);
  }
  for (const occurrence of plan.enrol) await enrol(ctx, { programme, employment, occurrence, matched, zone, today: on });
}

// ---------------------------------------------------------------------------------------------
// Entry points of the group's enrolment

export interface SweepReport {
  readonly relationships: number;
}

/**
 * Enrols every relationship an active programme takes in today and reconciles those it enrolled;
 * closes its ended cycles and schedules the next day's sweep. A programme that is not active is
 * left alone and its sweep stops.
 */
export async function sweepProgramme(ctx: CommandContext, programmeId: Id): Promise<SweepReport> {
  const row = await programmeRow(ctx, programmeId);
  if (!row || !enrols(row.state)) return { relationships: 0 };
  const zoneOf = await zones(ctx);
  const on = today(ctx.clock, zoneOf.organization);
  const programme = await loadProgramme(ctx, row);
  const matching = await relationshipFacts(ctx, { on, predicates: row.eligibility.predicates });
  const enrolled = await ctx.tx.selectDistinct({ relationshipId: performanceReview.relationshipId }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.programmeId, row.id), inArray(performanceReview.state, ['pending', 'collecting', 'concluding', 'ready'])));
  const ids = [...new Set([
    ...matching.map(facts => facts.relationshipId),
    ...(row.eligibility.include as readonly Id[]),
    ...enrolled.map(entry => entry.relationshipId),
  ])].filter(id => !row.eligibility.exclude.includes(id));
  for (const relationshipId of ids) await syncOne(ctx, programme, relationshipId, zoneOf);
  await closeEndedCycles(ctx, row, on);
  await schedule(ctx, programmeSweepWork, {
    subject: { kind: programmeKind, id: row.id },
    key: `programme-sweep:${row.id}`,
    due: { date: LocalDate.addDays(on, 1), timeZone: zoneOf.organization },
    payload: { programmeId: row.id },
  });
  return { relationships: ids.length };
}

/** Stops a programme's daily sweep (paused or retired). */
export async function stopSweep(ctx: CommandContext, programmeId: Id): Promise<void> {
  await cancel(ctx, programmeSweepWork, { key: `programme-sweep:${programmeId}` });
}

/** Cancels a programme's pending reviews (it was retired), with the reason. */
export async function cancelPendingOfProgramme(ctx: CommandContext, programmeId: Id, reason: string): Promise<number> {
  const rows = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.programmeId, programmeId), eq(performanceReview.state, 'pending')))
    .for('update');
  for (const row of rows) await cancelPending(ctx, row, reason);
  return rows.length;
}

async function cancelPending(ctx: CommandContext, row: ReviewRow, reason: string): Promise<void> {
  await ctx.tx.update(performanceReview)
    .set({ state: 'cancelled', stateReason: reason, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(performanceReview.id, row.id));
  await cancel(ctx, reviewOpensWork, { key: `review-opens:${row.id}` });
  await recordAuditEvent(ctx, {
    action: 'performance.review.cancelled',
    subject: reviewSubject(row),
    reason,
    changes: [{ table: performanceReview, id: row.id, fields: [{ column: performanceReview.state, from: 'pending', to: 'cancelled' }] }],
  });
}

/** One relationship against every active programme (confirmed, or a Movement applied to it). */
export async function syncRelationshipEnrolment(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const rows = await ctx.tx.select().from(performanceReviewProgramme)
    .where(and(eq(performanceReviewProgramme.organizationId, ctx.organization.id), eq(performanceReviewProgramme.state, 'active')));
  if (rows.length === 0) return;
  const zoneOf = await zones(ctx);
  for (const row of rows) {
    if (row.eligibility.exclude.includes(relationshipId)) continue;
    await syncOne(ctx, await loadProgramme(ctx, row), relationshipId, zoneOf);
  }
}

/** A cancelled relationship's pending programme reviews are cancelled. */
export async function cancelPendingOf(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const rows = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.relationshipId, relationshipId), eq(performanceReview.state, 'pending')))
    .for('update');
  for (const row of rows) await cancelPending(ctx, row, 'relationship_cancelled');
}

/**
 * Opens a pending review on its day (the due work, or at once): pins its context on that day and
 * opens its forms and raters. A relationship that ended by then cancels it; anything else not
 * pending any more is left alone.
 */
export async function openEnrolledReview(ctx: CommandContext, reviewId: Id): Promise<void> {
  const row = await lockedReview(ctx, reviewId);
  if (!row || row.state !== 'pending' || !row.templateVersionId) return;
  const zoneOf = await zones(ctx);
  const on = today(ctx.clock, zoneOf.of(row.legalEntityId));
  const employment = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
  if (!employment || (employment.end !== null && employment.end < on)) {
    await cancelPending(ctx, row, 'relationship_ended');
    return;
  }
  const pinOn = LocalDate.max(on, employment.start);
  const [facts] = await relationshipFacts(ctx, { on: pinOn, relationshipIds: [row.relationshipId] });
  const found = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: pinOn });
  let manager: { relationshipId: Id; personId: Id } | null = null;
  if (found.relationshipId) {
    const managing = await people(ctx).employment(ctx, { relationshipId: found.relationshipId });
    if (managing && managing.personId !== row.personId) manager = { relationshipId: found.relationshipId, personId: managing.personId };
  }
  const version = await findTemplateVersion(ctx, row.templateVersionId);
  const usesCompetencies = version.definition.sections.some(entry => entry.instrument === 'competencies');
  await openPendingReview(ctx, {
    reviewId: row.id,
    version: row.version,
    flags: row.flags,
    cycleId: row.cycleId,
    definition: version.definition,
    templateName: version.name,
    personId: row.personId,
    jobId: facts ? known(facts.jobId) : null,
    unitId: facts ? known(facts.unitId) : null,
    establishmentId: facts ? known(facts.establishmentId) : null,
    manager,
    profile: usesCompetencies ? await pinnedProfile(ctx, row.relationshipId, pinOn, new Map()) : [],
  });
  await recordAuditEvent(ctx, {
    action: 'performance.review.opened',
    subject: reviewSubject(row),
    changes: [{ table: performanceReview, id: row.id, fields: [{ column: performanceReview.state, from: 'pending', to: 'collecting' }] }],
  });
}
