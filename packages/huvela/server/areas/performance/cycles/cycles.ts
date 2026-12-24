/**
 * Calendar Review Cycles: HR saves a draft with a published template version, the Assessment
 * Period, stage dates and an eligibility rule, previews the population with reasons and launches
 * it.
 *
 * - `saveCycleDraft` (`huvela.performance.manage`): creates or replaces a draft (send the version
 *   last read). The template version is pinned now and at launch; the dates must run in order.
 * - `previewPopulation`: the relationships the rule takes in on the reference date, each with what
 *   it matched and its warnings, the ones explicitly or by date left out, and the population's hash.
 * - `launchCycle`: recomputes the population itself and refuses `population_changed` when its hash
 *   differs from the preview's; then opens one review per relationship, pinning its Job, unit,
 *   Establishment, Legal Entity, Reviewing Manager (`managerOf` on the reference date, whatever its
 *   source) and competency profile, with the forms and raters of its Relations.
 * - `cancelCycle`: a draft only; a launched cycle cannot be cancelled.
 * - Reads: `cycles` (with counts by review state), `cycle` (counts by state) and `cycleReviews` (the
 *   reviews HR's Grant reaches, through the access module).
 *
 * Settings of a cycle name no Person: its Host Permission is the check. Its reviews are about
 * people: read through `readWithAccess` under `huvela.performance.view`.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { linkedUsersOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type RelationshipFacts, parseRelationshipPredicates, people, relationshipFacts } from '../../../kernel/people-port';
import { listLegalEntities } from '../../../kernel/structure';
import { type Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { competencyDetail, resolveProfile, scaleVersion } from '../../competencies';
import { openReview } from '../reviews/opening';
import { performanceReviewRater } from '../reviews/schema';
import { PERFORMANCE_MANAGE, PERFORMANCE_VIEW, actorLabel, cycleKind, notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import type { LocalizedText } from '../templates/common';
import { type FormCompetency, hasOverall } from '../templates/domain/definition';
import { findTemplateVersion } from '../templates/templates';
import { type Candidate, type EligibilityRule, type ExcludedEntry, type IncludedEntry, evaluatePopulation, ruleProblem } from './eligibility';
import { cycleLaunched } from './events';
import {
  type CycleOrigin, type CycleState, type ReviewFlag, type ReviewState, type StoredEligibility, type StoredSchedule, performanceCycle, performanceReview,
} from './schema';

import { performanceDefaultsOf } from '../settings-store';

type CycleRow = typeof performanceCycle.$inferSelect;

/**
 * A review's cycle as the review reads it: a programme's review carries the template version it
 * pinned at enrolment and its own stage dates, a calendar cycle's review its cycle's.
 */
export function reviewCycle(cycle: CycleRow, review: { readonly templateVersionId: Id | null; readonly schedule: StoredSchedule | null }): CycleRow {
  if (review.templateVersionId === null && review.schedule === null) return cycle;
  return { ...cycle, templateVersionId: review.templateVersionId ?? cycle.templateVersionId, schedule: review.schedule ?? cycle.schedule };
}

const MAX_NAME = 120;

export async function findCycle(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CycleRow> {
  const query = ctx.tx.select().from(performanceCycle)
    .where(and(eq(performanceCycle.organizationId, ctx.organization.id), eq(performanceCycle.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('performance_cycle');
  return row;
}

/** A Local Date from an input, or `invalid_input` on its field. */
function dateAt(value: unknown, path: readonly (string | number)[]): LocalDate {
  try {
    return LocalDate.parse(value as string);
  }
  catch {
    throw refuse('invalid_input', 'date_invalid', path);
  }
}

// ---------------------------------------------------------------------------------------------
// The rule and the schedule

export interface EligibilityInput {
  readonly predicates?: readonly unknown[];
  readonly admittedOnOrBefore?: LocalDate | null;
  readonly include?: readonly Id[];
  readonly exclude?: readonly Id[];
}

function ruleOf(input: EligibilityInput | undefined): EligibilityRule {
  let predicates;
  try {
    predicates = parseRelationshipPredicates((input?.predicates ?? []) as never);
  }
  catch {
    throw refuse('invalid_input', 'predicates_invalid', ['rule', 'predicates']);
  }
  const rule: EligibilityRule = {
    predicates,
    admittedOnOrBefore: input?.admittedOnOrBefore ? dateAt(input.admittedOnOrBefore, ['rule', 'admittedOnOrBefore']) : null,
    include: [...new Set(input?.include ?? [])],
    exclude: [...new Set(input?.exclude ?? [])],
  };
  const problem = ruleProblem(rule);
  if (problem) throw refuse('invalid_input', problem, ['rule', 'include']);
  return rule;
}

const storedRule = (rule: EligibilityRule): StoredEligibility => ({
  predicates: rule.predicates,
  admittedOnOrBefore: rule.admittedOnOrBefore,
  include: rule.include,
  exclude: rule.exclude,
});

const ruleFromStored = (stored: StoredEligibility): EligibilityRule => ({
  predicates: parseRelationshipPredicates(stored.predicates),
  admittedOnOrBefore: stored.admittedOnOrBefore ? LocalDate.parse(stored.admittedOnOrBefore) : null,
  include: stored.include,
  exclude: stored.exclude,
});

export interface ScheduleInput {
  readonly answeringDue: LocalDate;
  /** Default seven days after the due date. */
  readonly answeringCutoff?: LocalDate | null;
  readonly conclusionDue: LocalDate;
  readonly releaseFrom: LocalDate;
  readonly releaseUntil: LocalDate;
}

function scheduleOf(input: ScheduleInput | undefined, cutoffDays: number): StoredSchedule {
  if (!input) throw refuse('invalid_input', 'date_invalid', ['schedule']);
  const answeringDue = dateAt(input.answeringDue, ['schedule', 'answeringDue']);
  const answeringCutoff = input.answeringCutoff ? dateAt(input.answeringCutoff, ['schedule', 'answeringCutoff']) : LocalDate.addDays(answeringDue, cutoffDays);
  const conclusionDue = dateAt(input.conclusionDue, ['schedule', 'conclusionDue']);
  const releaseFrom = dateAt(input.releaseFrom, ['schedule', 'releaseFrom']);
  const releaseUntil = dateAt(input.releaseUntil, ['schedule', 'releaseUntil']);
  if (answeringCutoff < answeringDue) throw refuse('invalid_input', 'cutoff_before_due', ['schedule', 'answeringCutoff']);
  if (conclusionDue < answeringDue) throw refuse('invalid_input', 'conclusion_before_answering', ['schedule', 'conclusionDue']);
  if (releaseUntil < answeringDue) throw refuse('invalid_input', 'release_before_answering', ['schedule', 'releaseUntil']);
  if (releaseUntil < releaseFrom) throw refuse('invalid_input', 'release_window_reversed', ['schedule', 'releaseUntil']);
  return { answeringDue, answeringCutoff, conclusionDue, releaseFrom, releaseUntil };
}

// ---------------------------------------------------------------------------------------------
// The population

export interface PopulationEntry extends IncludedEntry {
  readonly displayName: string;
}

export interface ExcludedPopulationEntry extends ExcludedEntry {
  readonly displayName: string;
}

export interface PopulationPreview {
  readonly referenceDate: LocalDate;
  readonly hash: string;
  readonly included: readonly PopulationEntry[];
  readonly excluded: readonly ExcludedPopulationEntry[];
  readonly counts: { readonly included: number; readonly excluded: number; readonly noUserAccount: number; readonly noReviewingManager: number };
}

/** Facts standing for a relationship not in force on the date, so the rule can say so. */
function notInForceFacts(id: Id, employment: { personId: Id; legalEntityId: Id; start: LocalDate; end: LocalDate | null }, on: LocalDate): RelationshipFacts {
  return {
    relationshipId: id,
    personId: employment.personId,
    on,
    legalEntityId: employment.legalEntityId,
    kind: 'employee',
    start: employment.start,
    end: employment.end,
    serviceFrom: employment.start,
    establishmentId: 'unknown',
    workLocationId: 'unknown',
    arrangement: 'unknown',
    unitId: 'unknown',
    unitLine: 'unknown',
    jobId: 'unknown',
    workerCategory: 'unknown',
    managesPeople: false,
  };
}

/** The candidates of a rule: every relationship in force on the date, and the explicitly named ones. */
async function candidatesOf(ctx: OperationContext, rule: EligibilityRule, on: LocalDate): Promise<Candidate[]> {
  const all: RelationshipFacts[] = [...await relationshipFacts(ctx, { on, predicates: [] })];
  const known = new Set(all.map(facts => facts.relationshipId));
  for (const id of [...rule.include, ...rule.exclude] as Id[]) {
    if (known.has(id)) continue;
    const employment = await people(ctx).employment(ctx, { relationshipId: id });
    if (!employment) throw refuse('invalid_input', 'relationship_unknown', ['rule', rule.include.includes(id) ? 'include' : 'exclude']);
    all.push(notInForceFacts(id, employment, on));
    known.add(id);
  }
  const users = await linkedUsersOf(ctx, all.map(facts => facts.personId));
  const candidates: Candidate[] = [];
  for (const facts of all) {
    const found = await people(ctx).managerOf(ctx, { relationshipId: facts.relationshipId, on });
    let manager: Candidate['manager'] = null;
    if (found.relationshipId) {
      const employment = await people(ctx).employment(ctx, { relationshipId: found.relationshipId });
      if (employment) manager = { relationshipId: found.relationshipId, personId: employment.personId };
    }
    candidates.push({ facts, hasUserAccount: users.has(facts.personId), manager });
  }
  return candidates;
}

async function populationOf(ctx: OperationContext, rule: EligibilityRule, on: LocalDate) {
  const candidates = await candidatesOf(ctx, rule, on);
  return { population: evaluatePopulation(rule, candidates, on), candidates };
}

async function named<T extends { personId: string }>(ctx: OperationContext, entries: readonly T[]): Promise<(T & { displayName: string })[]> {
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(entries.map(entry => entry.personId as Id))], purpose: 'sort' });
  return entries.map(entry => ({ ...entry, displayName: names.get(entry.personId as Id) ?? '' }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

async function previewOf(ctx: OperationContext, on: LocalDate, population: ReturnType<typeof evaluatePopulation>): Promise<PopulationPreview> {
  const included = await named(ctx, population.included);
  const excluded = await named(ctx, population.excluded);
  return {
    referenceDate: on,
    hash: population.hash,
    included,
    excluded,
    counts: {
      included: included.length,
      excluded: excluded.length,
      noUserAccount: included.filter(entry => entry.warnings.includes('no_user_account')).length,
      noReviewingManager: included.filter(entry => entry.warnings.includes('no_reviewing_manager')).length,
    },
  };
}

/** Who a rule takes in on a date, with reasons and warnings, and the hash to launch with. */
export const previewPopulation = defineQuery('performance.previewPopulation', async (ctx, input: { rule?: EligibilityInput; referenceDate: LocalDate }): Promise<PopulationPreview> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const on = dateAt(input.referenceDate, ['referenceDate']);
  const { population } = await populationOf(ctx, ruleOf(input.rule), on);
  return previewOf(ctx, on, population);
});

/** The population of a draft cycle, with its own rule and reference date. */
export const cyclePopulation = defineQuery('performance.cyclePopulation', async (ctx, input: { cycleId: Id }): Promise<PopulationPreview> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const row = await findCycle(ctx, input.cycleId);
  const { population } = await populationOf(ctx, ruleFromStored(row.eligibility), row.referenceDate);
  return previewOf(ctx, row.referenceDate, population);
});

// ---------------------------------------------------------------------------------------------
// Drafts

export interface SaveCycleDraftInput {
  readonly cycleId?: Id | null;
  readonly name: string;
  readonly templateVersionId: Id;
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
  readonly referenceDate: LocalDate;
  readonly schedule: ScheduleInput;
  readonly rule?: EligibilityInput;
  readonly timeZone?: string | null;
  readonly id?: Id;
}

export interface CycleView {
  readonly id: Id;
  readonly name: string;
  readonly origin: CycleOrigin;
  readonly state: CycleState;
  readonly version: number;
  readonly template: { readonly id: Id; readonly versionId: Id; readonly number: number; readonly name: LocalizedText; readonly developmentOnly: boolean };
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
  readonly referenceDate: LocalDate;
  readonly schedule: StoredSchedule;
  readonly timeZone: string;
  readonly rule: StoredEligibility;
  readonly launchedAt: Instant | null;
  /** A programme's cycle: its programme and the anchor month it gathers. */
  readonly programme: { readonly id: Id; readonly anchorMonth: string } | null;
  /** Reviews by state (all of them; HR's Grant decides only which can be opened). */
  readonly counts: Readonly<Partial<Record<ReviewState, number>>>;
  readonly total: number;
}

export async function cycleView(ctx: OperationContext, row: CycleRow): Promise<CycleView> {
  const version = await findTemplateVersion(ctx, row.templateVersionId);
  const counts = await ctx.tx.select({ state: performanceReview.state, count: sql<number>`count(*)::int` }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, row.id)))
    .groupBy(performanceReview.state);
  const byState: Partial<Record<ReviewState, number>> = {};
  for (const entry of counts) byState[entry.state] = entry.count;
  return {
    id: row.id,
    name: row.name,
    origin: row.origin,
    state: row.state,
    version: row.version,
    template: { id: version.templateId, versionId: version.id, number: version.number, name: version.name, developmentOnly: !hasOverall(version.definition) },
    period: { from: row.periodFrom, to: row.periodTo },
    referenceDate: row.referenceDate,
    schedule: row.schedule,
    timeZone: row.timeZone,
    rule: row.eligibility,
    launchedAt: row.launchedAt ?? null,
    programme: row.programmeId && row.anchorMonth ? { id: row.programmeId, anchorMonth: row.anchorMonth } : null,
    counts: byState,
    total: counts.reduce((sum, entry) => sum + entry.count, 0),
  };
}

async function defaultZone(ctx: OperationContext): Promise<TimeZone> {
  const entities = await listLegalEntities(ctx, {});
  return entities[0]?.timeZone ?? TimeZone.utc;
}

/** Creates or replaces a draft cycle (send the version last read when editing). */
export const saveCycleDraft = defineCommand('performance.saveCycleDraft', async (ctx, input: SaveCycleDraftInput): Promise<CycleView> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0 || name.length > MAX_NAME) throw refuse('invalid_input', 'name_required', ['name']);
  const version = await findTemplateVersion(ctx, input.templateVersionId);
  const periodFrom = dateAt(input.period?.from, ['period', 'from']);
  const periodTo = dateAt(input.period?.to, ['period', 'to']);
  if (periodTo < periodFrom) throw refuse('invalid_input', 'period_reversed', ['period', 'to']);
  const referenceDate = dateAt(input.referenceDate, ['referenceDate']);
  const { defaults } = await performanceDefaultsOf(ctx);
  const schedule = { ...scheduleOf(input.schedule, defaults.cutoffDays), reminder: defaults.reminder,
    acknowledgementDays: defaults.acknowledgementDays, contestDays: defaults.contestDays };
  const rule = storedRule(ruleOf(input.rule));
  let timeZone: TimeZone;
  try {
    timeZone = input.timeZone ? TimeZone.parse(input.timeZone) : await defaultZone(ctx);
  }
  catch {
    throw refuse('invalid_input', 'time_zone_invalid', ['timeZone']);
  }
  const values = {
    name,
    templateVersionId: version.id,
    periodFrom,
    periodTo,
    referenceDate,
    schedule,
    timeZone,
    eligibility: rule,
    updatedAt: ctx.clock.now(),
  };
  if (input.cycleId) {
    const row = await findCycle(ctx, input.cycleId, { lock: true });
    ctx.expectVersion(row.version);
    if (row.state !== 'draft') throw refuse('domain_rule_violated', 'cycle_not_draft');
    const [updated] = await ctx.tx.update(performanceCycle).set({ ...values, schedule: { ...schedule,
      reminder: row.schedule.reminder, acknowledgementDays: row.schedule.acknowledgementDays, contestDays: row.schedule.contestDays,
    }, version: row.version + 1 }).where(eq(performanceCycle.id, row.id)).returning();
    await recordAuditEvent(ctx, {
      action: 'performance.cycle.draft_saved',
      subject: { kind: cycleKind, id: row.id },
      changes: [{ table: performanceCycle, id: row.id, fields: [performanceCycle.name, performanceCycle.schedule, performanceCycle.eligibility, performanceCycle.templateVersionId] }],
    });
    return cycleView(ctx, updated!);
  }
  const [created] = await ctx.tx.insert(performanceCycle).values({ id: input.id ?? newId(), organizationId: ctx.organization.id, origin: 'calendar', state: 'draft', ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.cycle.created',
    subject: { kind: cycleKind, id: created!.id },
    changes: [{ table: performanceCycle, id: created!.id, fields: [{ column: performanceCycle.name, to: name }, performanceCycle.templateVersionId, performanceCycle.eligibility] }],
  });
  return cycleView(ctx, created!);
});

/** Cancels a draft cycle, with a reason. */
export const cancelCycle = defineCommand('performance.cancelCycle', async (ctx, input: { cycleId: Id; reason: string }): Promise<CycleView> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const row = await findCycle(ctx, input.cycleId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'cycle_not_draft');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  const [updated] = await ctx.tx.update(performanceCycle)
    .set({ state: 'cancelled', cancelReason: reason, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(performanceCycle.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.cycle.cancelled',
    subject: { kind: cycleKind, id: row.id },
    reason,
    changes: [{ table: performanceCycle, id: row.id, fields: [{ column: performanceCycle.state, from: 'draft', to: 'cancelled' }] }],
  });
  return cycleView(ctx, updated!);
});

// ---------------------------------------------------------------------------------------------
// Launch

export interface PinnedLevels {
  readonly levels: FormCompetency['levels'];
  readonly description: LocalizedText;
}

/** The pinned profile of a relationship: its resolved competencies with their levels and anchors. */
export async function pinnedProfile(ctx: CommandContext, relationshipId: Id, on: LocalDate, cache: Map<string, PinnedLevels>): Promise<FormCompetency[]> {
  const resolved = await resolveProfile(ctx, { relationshipId, date: on });
  const pinned: FormCompetency[] = [];
  for (const entry of resolved.entries) {
    const key = `${entry.competencyId}:${entry.versionId}`;
    let found = cache.get(key);
    if (!found) {
      const detail = await competencyDetail(ctx, { id: entry.competencyId });
      found = detail.current.id === entry.versionId
        ? { levels: detail.current.levels.map(level => ({ level: level.level, name: level.name, anchor: level.anchor })), description: detail.current.description }
        : { levels: (await scaleVersion(ctx, { id: entry.scaleVersionId })).levels.map(level => ({ level: level.level, name: level.name, anchor: level.anchor })), description: {} };
      cache.set(key, found);
    }
    pinned.push({
      competencyId: entry.competencyId,
      code: entry.code,
      versionId: entry.versionId,
      scaleVersionId: entry.scaleVersionId,
      expectedLevel: entry.expectedLevel,
      name: entry.name,
      description: found.description,
      levels: found.levels,
    });
  }
  return pinned;
}

export const known = <T>(value: T | 'unknown'): T | null => (value === 'unknown' ? null : value);

/**
 * Launches a draft cycle: recomputes its population (refused `population_changed` when it differs
 * from the preview's hash), then opens a review for every relationship in it. Send the version last
 * read.
 */
export const launchCycle = defineCommand('performance.launchCycle', async (ctx, input: { cycleId: Id; previewHash: string }): Promise<CycleView> => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  const row = await findCycle(ctx, input.cycleId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'cycle_not_draft');
  const version = await findTemplateVersion(ctx, row.templateVersionId);
  const { population, candidates } = await populationOf(ctx, ruleFromStored(row.eligibility), row.referenceDate);
  if (population.hash !== input.previewHash) throw refuse('domain_rule_violated', 'population_changed', ['previewHash']);
  if (population.included.length === 0) throw refuse('domain_rule_violated', 'population_empty');
  const usesCompetencies = version.definition.sections.some(entry => entry.instrument === 'competencies');
  const facts = new Map(candidates.map(candidate => [candidate.facts.relationshipId, candidate.facts]));
  const cache = new Map<string, PinnedLevels>();
  for (const entry of population.included) {
    const own = facts.get(entry.relationshipId as Id);
    const relationshipId = entry.relationshipId as Id;
    const personId = entry.personId as Id;
    const legalEntityId = entry.legalEntityId as Id;
    const reviewId = await openReview(ctx, {
      cycleId: row.id,
      definition: version.definition,
      templateName: version.name,
      relationshipId,
      personId,
      legalEntityId,
      jobId: own ? known(own.jobId) : null,
      unitId: own ? known(own.unitId) : null,
      establishmentId: own ? known(own.establishmentId) : null,
      manager: entry.manager ? { relationshipId: entry.manager.relationshipId as Id, personId: entry.manager.personId as Id } : null,
      profile: usesCompetencies ? await pinnedProfile(ctx, relationshipId, row.referenceDate, cache) : [],
      matched: entry.matched,
    });
    await recordAuditEvent(ctx, {
      action: 'performance.review.opened',
      subject: { kind: reviewKind, id: reviewId, personId, legalEntityId, employmentRelationshipId: relationshipId },
      changes: [{ table: performanceReview, id: reviewId, fields: [{ column: performanceReview.state, to: 'collecting' }] }],
    });
  }
  const now = ctx.clock.now();
  const [updated] = await ctx.tx.update(performanceCycle)
    .set({ state: 'running', populationHash: population.hash, launchedAt: now, launchedBy: actorLabel(ctx), updatedAt: now, version: row.version + 1 })
    .where(eq(performanceCycle.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.cycle.launched',
    subject: { kind: cycleKind, id: row.id },
    changes: [{ table: performanceCycle, id: row.id, fields: [{ column: performanceCycle.state, from: 'draft', to: 'running' }, performanceCycle.populationHash] }],
  });
  await publish(ctx, cycleLaunched, { subject: { kind: cycleKind, id: row.id }, data: { cycleId: row.id, reviews: population.included.length } });
  return cycleView(ctx, updated!);
});

// ---------------------------------------------------------------------------------------------
// Reads

/** Every cycle, newest first, with its counts. */
export const cycles = defineQuery('performance.cycles', async (ctx, _input: Record<string, never>): Promise<CycleView[]> => {
  requirePermission(ctx, PERFORMANCE_VIEW);
  const rows = await ctx.tx.select().from(performanceCycle)
    .where(eq(performanceCycle.organizationId, ctx.organization.id))
    .orderBy(desc(performanceCycle.periodTo), asc(performanceCycle.name));
  const views: CycleView[] = [];
  for (const row of rows) views.push(await cycleView(ctx, row));
  return views;
});

/** One cycle with its counts. */
export const cycle = defineQuery('performance.cycle', async (ctx, input: { cycleId: Id }): Promise<CycleView> => {
  requirePermission(ctx, PERFORMANCE_VIEW);
  return cycleView(ctx, await findCycle(ctx, input.cycleId));
});

export interface CycleReviewRow {
  readonly id: Id;
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly displayName: string;
  readonly reviewingManager: string | null;
  readonly state: ReviewState | null;
  readonly flags: readonly ReviewFlag[];
  readonly selfState: string | null;
  readonly managerState: string | null;
  /** A programme's review: the anchor date it was enrolled for and the day it opens. */
  readonly anchor: { readonly date: LocalDate; readonly opensOn: LocalDate | null } | null;
}

/** The reviews of a cycle HR's Grant reaches (`huvela.performance.view` with `performance`), by name. */
export const cycleReviews = defineQuery('performance.cycleReviews', async (ctx, input: { cycleId: Id }): Promise<CycleReviewRow[]> => {
  requirePermission(ctx, PERFORMANCE_VIEW);
  await findCycle(ctx, input.cycleId);
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_VIEW,
    subjectKind: reviewKind,
    subject: { person: performanceReview.personId, relationship: performanceReview.relationshipId, legalEntity: performanceReview.legalEntityId },
    tables: [performanceReview],
    query: async ({ where, select }) => ctx.tx.select({
      id: performanceReview.id,
      personId: performanceReview.personId,
      relationshipId: performanceReview.relationshipId,
      legalEntityId: performanceReview.legalEntityId,
      reviewingManagerPersonId: performanceReview.reviewingManagerPersonId,
      state: performanceReview.state,
      flags: performanceReview.flags,
      anchorDate: performanceReview.anchorDate,
      opensOn: performanceReview.opensOn,
      ...select,
    }).from(performanceReview)
      .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, input.cycleId), where)),
  });
  const ids = rows.map(row => row.id);
  const raterStates = ids.length === 0
    ? []
    : await ctx.tx.select({ reviewId: performanceReviewRater.reviewId, relation: performanceReviewRater.relation, state: performanceReviewRater.state })
        .from(performanceReviewRater)
        .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), inArray(performanceReviewRater.reviewId, ids)));
  const personIds = rows.flatMap(row => [...(row.personId ? [row.personId] : []), ...(row.reviewingManagerPersonId ? [row.reviewingManagerPersonId] : [])]);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'sort' });
  return rows.flatMap((row) => {
    if (!row.personId || !row.relationshipId || !row.legalEntityId) return [];
    return [{
      id: row.id,
      personId: row.personId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      displayName: names.get(row.personId) ?? '',
      reviewingManager: row.reviewingManagerPersonId ? names.get(row.reviewingManagerPersonId) ?? null : null,
      state: row.state ?? null,
      flags: row.flags ?? [],
      selfState: raterStates.find(entry => entry.reviewId === row.id && entry.relation === 'self')?.state ?? null,
      managerState: raterStates.find(entry => entry.reviewId === row.id && entry.relation === 'manager')?.state ?? null,
      anchor: row.anchorDate ? { date: row.anchorDate, opensOn: row.opensOn ?? null } : null,
    }];
  }).sort((a, b) => a.displayName.localeCompare(b.displayName));
});
