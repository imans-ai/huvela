/**
 * Reads of the `reviews` group.
 *
 * - `listReviews`, `getReview`: the specialist's pages, for reviews whose Legal Entities one of the
 *   viewer's `huvela.pay_reviews.manage` Grants covers; pools and budget figures come with them.
 * - `reviewRows`: the rows of one review through the access kernel, bound to the review (a planner's
 *   Grant of another review never reaches them); fields of `compensation` and
 *   `compensation_planning` are removed where the viewer's rule lacks them, and nobody reads their
 *   own planning row (ADR 0061).
 * - `worksheet`: a planner's sheet: their budget units and those below, the sheets, the pools with
 *   the budget meter and the roll-up, and the rows their area Grant reaches.
 * - `myWorksheets`: the reviews the viewer plans in, for My team.
 * - `reviewLetters`: the letters of a review, with their delivery.
 * - `reviewOutcome(ctx, { relationshipId, reviewId })`: for other areas, what a review decided for
 *   a relationship once it landed (amounts only then); before that only that it is not released.
 *   It runs no access projection: the calling area decides access for its own subject.
 */
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { linkedPersonOf, population, readWithAccess, scopesOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { linkedReviewAwards } from '../variable/reads';
import { type BudgetStage, type Meter, meterOf, rollUp } from './domain/budget';
import type { EligibilityRules } from './domain/eligibility';
import { type Component, type ComponentPercents, type GuidelineMatrix, type RowFlag, type SignalSource, guidelineFor } from './domain/guidance';
import { subtreeOf } from './domain/hierarchy';
import type { ReconciliationKind } from './domain/reconcile';
import { MANAGE, PLAN, notFound, participantKind, requirePermission } from './kinds';
import { packagesOf } from './packages';
import { type GoalResult, goalResults } from './ports';
import { nodesOf } from './population';
import {
  type Baseline, type ItemResolution, type LandingState, type PackageState, type ParticipantState, type ProposalGuidance, type ReviewFunding, type ReviewSettings,
  type ReviewState, type SheetState, compensationReview, compensationReviewLetter, compensationReviewParticipant, compensationReviewReconciliationItem,
} from './schema';
import { type BudgetUnitRow, type ParticipantRow, type PoolRow, type ReviewRow, budgetUnitsOf, findReview, participantsOf, poolsOf, sheetsOf } from './store';

export interface ReviewSummary {
  readonly id: Id;
  readonly name: string;
  readonly state: ReviewState;
  readonly periodFrom: LocalDate;
  readonly periodTo: LocalDate;
  readonly effectiveDate: LocalDate;
  readonly releaseDate: LocalDate;
  readonly legalEntityIds: readonly Id[];
  readonly participants: number;
  readonly version: number;
}

export interface BudgetUnitView {
  readonly id: Id;
  readonly parentId: Id | null;
  readonly name: string;
  readonly unitId: Id | null;
  readonly plannerPersonId: Id;
  readonly plannerName: string;
  readonly sheet: { readonly id: Id; readonly state: SheetState; readonly returnNote: string | null; readonly version: number } | null;
  /** The unit's own pools, per currency, and the roll-up of its subtree. */
  readonly pools: readonly PoolView[];
  readonly rollUp: readonly { readonly currency: string; readonly meter: Meter }[];
  readonly rows: number;
}

export interface PoolView {
  readonly id: Id;
  readonly currency: string;
  readonly method: PoolRow['method'];
  readonly meter: Meter;
  readonly version: number;
  readonly holdback: string;
}

export interface PackageView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly part: number;
  readonly revision: number;
  readonly state: PackageState;
  readonly approvalCaseId: Id | null;
  readonly facts: Readonly<Record<string, string | number | boolean>>;
  readonly rows: number;
}

export interface ReconciliationItemView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly name: string;
  readonly kind: ReconciliationKind;
  readonly state: 'open' | 'resolved';
  readonly resolution: ItemResolution | null;
  readonly version: number;
}

export interface ReviewDetail extends ReviewSummary {
  readonly components: readonly Component[];
  readonly eligibility: EligibilityRules;
  readonly matrix: GuidelineMatrix;
  readonly signalSource: SignalSource;
  readonly funding: ReviewFunding;
  readonly settings: ReviewSettings;
  readonly budgetUnits: readonly BudgetUnitView[];
  readonly packages: readonly PackageView[];
  readonly landing: Readonly<Partial<Record<LandingState, number>>>;
  readonly items: readonly ReconciliationItemView[];
}

/** A row as the viewer may see it: pay (`compensation`) and the proposal (`compensation_planning`) only where the rule carries them. */
export interface ReviewRowView {
  readonly id: Id;
  readonly reviewId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly budgetUnitId: Id;
  readonly routedUpward: boolean;
  readonly plannedByCompensation: boolean;
  readonly currency: string | null;
  readonly proration: string;
  readonly state: ParticipantState;
  readonly exclusionReason: string | null;
  readonly landing: LandingState;
  readonly landingNote: string | null;
  readonly baseline?: Baseline;
  readonly components?: ComponentPercents | null;
  readonly newAmount?: string | null;
  readonly newJobId?: Id | null;
  readonly planningBand?: string | null;
  readonly justification?: string | null;
  readonly guidance?: ProposalGuidance | null;
  readonly flags?: readonly RowFlag[] | null;
  readonly consumption?: string | null;
  readonly protectedLeave?: boolean | null;
  readonly reviewRequested?: boolean;
  readonly revision: number;
  readonly packageId: Id | null;
  readonly movementId: Id | null;
  readonly communicatedAt: string | null;
  readonly version: number;
  /** The fields the viewer's rule does not carry. */
  readonly hidden: readonly string[];
  readonly linkedAwards?: readonly { readonly id: Id; readonly amount: string | null; readonly currency: string; readonly payment: LocalDate }[];
}

const summaryOf = (row: ReviewRow, participants: number): ReviewSummary => ({
  id: row.id,
  name: row.name,
  state: row.state,
  periodFrom: row.periodFrom,
  periodTo: row.periodTo,
  effectiveDate: row.effectiveDate,
  releaseDate: row.releaseDate,
  legalEntityIds: row.legalEntityIds,
  participants,
  version: row.version,
});

/** Whether one of the viewer's Grants of `MANAGE` covers every Legal Entity of a review. */
async function covered(ctx: OperationContext): Promise<(review: Pick<ReviewRow, 'legalEntityIds'>) => boolean> {
  const scopes = (await scopesOf(ctx, { capability: MANAGE })).scopes;
  return review => review.legalEntityIds.every(id => scopes.some(scope => scope.legalEntityIds === null || scope.legalEntityIds.includes(id)));
}

const stageOf = (row: Pick<ParticipantRow, 'state' | 'landing'>): BudgetStage => {
  if (row.state === 'excluded' || row.landing === 'excluded' || row.landing === 'unchanged') return 'excluded';
  if (row.landing === 'landed') return 'committed';
  if (row.landing === 'ready' || row.landing === 'awaiting_acceptance' || row.landing === 'stale') return 'reserved';
  return 'proposed';
};

/** The meters of every pool and the roll-up, from all the review's rows. */
function metersOf(units: readonly BudgetUnitRow[], pools: readonly PoolRow[], rows: readonly ParticipantRow[]) {
  const meters = pools.map(pool => ({
    pool,
    meter: meterOf(pool.authorised, rows
      .filter(row => row.budgetUnitId === pool.budgetUnitId && row.currency === pool.currency && row.consumption !== null)
      .map(row => ({ consumption: row.consumption!, stage: stageOf(row) }))),
  }));
  const rolled = rollUp(nodesOf(units), meters.map(item => ({ budgetUnitId: item.pool.budgetUnitId, currency: item.pool.currency, meter: item.meter })));
  return { meters, rolled };
}

async function unitViews(ctx: OperationContext, review: ReviewRow, units: readonly BudgetUnitRow[], rows: readonly ParticipantRow[]): Promise<BudgetUnitView[]> {
  const sheets = await sheetsOf(ctx, review.id);
  const pools = await poolsOf(ctx, review.id);
  const { meters, rolled } = metersOf(units, pools, rows);
  const names = units.length > 0 ? await people(ctx).displayNames(ctx, { personIds: [...new Set(units.map(unit => unit.plannerPersonId))], purpose: 'everyday' }) : new Map<Id, string>();
  return units.map((unit) => {
    const sheet = sheets.find(item => item.budgetUnitId === unit.id);
    return {
      id: unit.id,
      parentId: unit.parentId,
      name: unit.name,
      unitId: unit.unitId,
      plannerPersonId: unit.plannerPersonId,
      plannerName: names.get(unit.plannerPersonId) ?? '',
      sheet: sheet ? { id: sheet.id, state: sheet.state, returnNote: sheet.returnNote, version: sheet.version } : null,
      pools: meters.filter(item => item.pool.budgetUnitId === unit.id).map(item => ({ id: item.pool.id, currency: item.pool.currency, method: item.pool.method, meter: item.meter, version: item.pool.version, holdback: item.pool.holdback })),
      rollUp: [...(rolled.get(unit.id) ?? new Map<string, Meter>())].map(([currency, meter]) => ({ currency, meter })),
      rows: rows.filter(row => row.budgetUnitId === unit.id && row.state === 'included').length,
    };
  });
}

/** The reviews the viewer manages, newest first. */
export const listReviews = defineQuery('compensation.listReviews', async (ctx, input: { state?: ReviewState }): Promise<ReviewSummary[]> => {
  requirePermission(ctx, MANAGE);
  const covers = await covered(ctx);
  const rows = await ctx.tx.select().from(compensationReview).where(eq(compensationReview.organizationId, ctx.organization.id)).orderBy(desc(compensationReview.createdAt));
  const visible = rows.filter(row => covers(row) && (!input.state || row.state === input.state));
  const counts = new Map<Id, number>();
  if (visible.length > 0) {
    const participants = await ctx.tx.select({ reviewId: compensationReviewParticipant.reviewId }).from(compensationReviewParticipant)
      .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), inArray(compensationReviewParticipant.reviewId, visible.map(row => row.id)), eq(compensationReviewParticipant.state, 'included')));
    for (const row of participants) counts.set(row.reviewId, (counts.get(row.reviewId) ?? 0) + 1);
  }
  return visible.map(row => summaryOf(row, counts.get(row.id) ?? 0));
});

/** One review with its hierarchy, pools, packages, landing counts and open reconciliation items. */
export const getReview = defineQuery('compensation.getReview', async (ctx, input: { id: Id }): Promise<ReviewDetail> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id);
  if (!(await covered(ctx))(review)) throw notFound('compensation_review');
  const units = await budgetUnitsOf(ctx, review.id);
  const rows = await participantsOf(ctx, review.id);
  const packages = await packagesOf(ctx, review.id);
  const landing: Partial<Record<LandingState, number>> = {};
  for (const row of rows) if (row.state === 'included') landing[row.landing] = (landing[row.landing] ?? 0) + 1;
  const items = await ctx.tx.select().from(compensationReviewReconciliationItem)
    .where(and(eq(compensationReviewReconciliationItem.organizationId, ctx.organization.id), eq(compensationReviewReconciliationItem.reviewId, review.id)))
    .orderBy(desc(compensationReviewReconciliationItem.createdAt));
  const itemNames = items.length > 0 ? await people(ctx).displayNames(ctx, { personIds: [...new Set(items.map(item => item.personId))], purpose: 'everyday' }) : new Map<Id, string>();
  return {
    ...summaryOf(review, rows.filter(row => row.state === 'included').length),
    components: review.components,
    eligibility: review.eligibility,
    matrix: review.matrix,
    signalSource: review.signalSource,
    funding: review.funding,
    settings: review.settings,
    budgetUnits: await unitViews(ctx, review, units, rows),
    packages: packages.map(item => ({
      id: item.id,
      legalEntityId: item.legalEntityId,
      part: item.part,
      revision: item.revision,
      state: item.state,
      approvalCaseId: item.approvalCaseId,
      facts: item.facts,
      rows: rows.filter(row => row.packageId === item.id).length,
    })),
    landing,
    items: items.map(item => ({
      id: item.id,
      relationshipId: item.relationshipId,
      name: itemNames.get(item.personId) ?? '',
      kind: item.kind,
      state: item.state,
      resolution: item.resolution,
      version: item.version,
    })),
  };
});

const table = compensationReviewParticipant;

function rowColumns() {
  return {
    id: table.id,
    reviewId: table.reviewId,
    relationshipId: table.relationshipId,
    personId: table.personId,
    legalEntityId: table.legalEntityId,
    budgetUnitId: table.budgetUnitId,
    routedUpward: table.routedUpward,
    plannedByCompensation: table.plannedByCompensation,
    currency: table.currency,
    proration: table.proration,
    state: table.state,
    exclusionReason: table.exclusionReason,
    landing: table.landing,
    landingNote: table.landingNote,
    baseline: table.baseline,
    components: table.components,
    newAmount: table.newAmount,
    newJobId: table.newJobId,
    planningBand: table.planningBand,
    justification: table.justification,
    guidance: table.guidance,
    flags: table.flags,
    consumption: table.consumption,
    protectedLeave: table.protectedLeave,
    reviewRequested: table.reviewRequested,
    revision: table.revision,
    packageId: table.packageId,
    movementId: table.movementId,
    communicatedAt: table.communicatedAt,
    version: table.version,
  };
}

type RowRead = Partial<ParticipantRow> & { id: Id; personId: Id; accessHidden: readonly string[] };

/** The rows of one review the viewer reaches under `capability`, bound to the review. */
async function readRows(ctx: OperationContext, input: { capability: typeof MANAGE; reviewId: Id; budgetUnitIds?: ReadonlySet<Id> }): Promise<ReviewRowView[]> {
  const rows = await readWithAccess<RowRead>(ctx, {
    capability: input.capability,
    subjectKind: participantKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId, resource: { kind: 'compensation_review', column: table.reviewId } },
    tables: [table],
    describe: { review: input.reviewId },
    query: ({ where, select }) => ctx.tx.select({ ...rowColumns(), ...select }).from(table)
      .where(and(
        eq(table.organizationId, ctx.organization.id),
        eq(table.reviewId, input.reviewId),
        input.budgetUnitIds ? inArray(table.budgetUnitId, [...input.budgetUnitIds]) : undefined,
        where,
      )) as unknown as Promise<readonly RowRead[]>,
  });
  const ids = [...new Set(rows.flatMap(row => row.personId === undefined ? [] : [row.personId]))];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'sort' }) : new Map<Id, string>();
  return rows.map((row) => {
    const { accessHidden, ...rest } = row;
    return { ...(rest as unknown as Omit<ReviewRowView, 'name' | 'hidden'>), name: (row.personId === undefined ? undefined : names.get(row.personId)) ?? '', hidden: accessHidden };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

async function withLinkedAwards(ctx: OperationContext, review: ReviewRow, rows: ReviewRowView[]): Promise<ReviewRowView[]> {
  const runIds = review.settings.awardRunIds ?? [];
  if (!runIds.length) return rows;
  const person = await linkedPersonOf(ctx);
  const visible = rows.filter(row => row.personId !== person && !row.hidden.includes('baseline') && !row.hidden.includes('components'));
  const entityByRelationship = new Map(visible.map(row => [row.relationshipId, row.legalEntityId]));
  const lines = await linkedReviewAwards(ctx, { runIds, relationshipIds: visible.map(row => row.relationshipId) });
  const byRelationship = new Map<Id, NonNullable<ReviewRowView['linkedAwards']>[number][]>();
  for (const { id, relationshipId, legalEntityId, amount, currency, payment } of lines) {
    if (entityByRelationship.get(relationshipId) !== legalEntityId) continue;
    const list = byRelationship.get(relationshipId) ?? [];
    list.push({ id, amount, currency, payment });
    byRelationship.set(relationshipId, list);
  }
  return rows.map(row => ({ ...row, linkedAwards: byRelationship.get(row.relationshipId) }));
}

/** Show the starting guideline on an unedited row, without opening any new Data Class. */
function startingGuidance(review: ReviewRow, rows: readonly ReviewRowView[]): ReviewRowView[] {
  return rows.map((row) => {
    if (row.guidance !== null || !row.baseline || row.hidden.includes('guidance')) return row;
    const guideline = guidelineFor(review.matrix, { band: row.planningBand ?? null, rangePosition: row.baseline.rangePosition, proration: row.proration });
    return { ...row, guidance: { ...guideline, signal: null, rangeWarnings: [] } };
  });
}

/** The rows of a review for the specialist's tabs. */
export const reviewRows = defineQuery('compensation.reviewRows', async (ctx, input: { id: Id }): Promise<ReviewRowView[]> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id);
  if (!(await covered(ctx))(review)) throw notFound('compensation_review');
  return withLinkedAwards(ctx, review, await readRows(ctx, { capability: MANAGE, reviewId: review.id }));
});

export interface WorksheetView {
  readonly review: ReviewSummary & { readonly components: readonly Component[]; readonly matrix: GuidelineMatrix; readonly signalSource: SignalSource; readonly overBudget: ReviewSettings['overBudget'] };
  /** The viewer's own budget units and those below them. */
  readonly budgetUnits: readonly BudgetUnitView[];
  /** The ids of the units the viewer plans directly. */
  readonly ownUnitIds: readonly Id[];
  readonly rows: readonly ReviewRowView[];
  /** Goal results of the period per row, or `unsupported` until goals registers its adapter; a null attainment stays null. */
  readonly goals: { readonly status: 'unsupported' } | { readonly status: 'supported'; readonly byRelationship: Readonly<Record<string, readonly GoalResult[]>> };
}

async function worksheetScope(ctx: OperationContext, reviewId: Id) {
  requirePermission(ctx, PLAN);
  const review = await findReview(ctx, reviewId);
  const person = await linkedPersonOf(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const own = units.filter(unit => person !== null && unit.plannerPersonId === person);
  if (own.length === 0 || review.state === 'draft' || review.state === 'cancelled') throw notFound('compensation_review');
  const nodes = nodesOf(units);
  const reach = new Set<Id>();
  for (const unit of own) for (const id of subtreeOf(nodes, unit.id)) reach.add(id);
  return { review, person, units, own, reach };
}

/** Only worksheet population AND one export Grant covering every selected class. */
export async function worksheetExportRows(ctx: OperationContext, reviewId: Id) {
  const capability = 'huvela.compensation.export';
  requirePermission(ctx, capability);
  const { person, reach } = await worksheetScope(ctx, reviewId);
  const subject = { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId, resource: { kind: 'compensation_review', column: table.reviewId } };
  const assigned = await population(ctx, { capability: PLAN, subjectKind: participantKind, subject });
  return readWithAccess(ctx, {
    capability, purpose: 'export', subjectKind: participantKind, subject, tables: [table],
    describe: { review: reviewId },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: table.id, version: table.version, components: table.components,
      planningBand: table.planningBand, newJobId: table.newJobId, newAmount: table.newAmount, baseline: table.baseline }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.reviewId, reviewId), eq(table.state, 'included'),
        eq(table.plannedByCompensation, false), ne(table.personId, person!), inArray(table.budgetUnitId, [...reach]), assigned, where))
      .orderBy(table.id),
  });
}

/** A planner's worksheet: their units and those below, with pools, the roll-up and the rows their Grant reaches. */
export const worksheet = defineQuery('compensation.worksheet', async (ctx, input: { reviewId: Id }): Promise<WorksheetView> => {
  const { review, units, own, reach } = await worksheetScope(ctx, input.reviewId);
  const all = await participantsOf(ctx, review.id);
  const views = (await unitViews(ctx, review, units, all)).filter(unit => reach.has(unit.id));
  const rows = startingGuidance(review, await withLinkedAwards(ctx, review, await readRows(ctx, { capability: PLAN, reviewId: review.id, budgetUnitIds: reach })));
  const port = goalResults();
  let goals: WorksheetView['goals'] = { status: 'unsupported' };
  if (port.status === 'supported') {
    const read = rows.length > 0 ? await port.port.goalResults(ctx, { relationshipIds: rows.map(row => row.relationshipId), period: { from: review.periodFrom, to: review.periodTo } }) : new Map<Id, readonly GoalResult[]>();
    goals = { status: 'supported', byRelationship: Object.fromEntries([...read].map(([id, results]) => [id, results.map(result => ({ ref: result.ref, attainment: result.attainment, final: result.final }))])) };
  }
  return {
    review: { ...summaryOf(review, all.filter(row => reach.has(row.budgetUnitId) && row.state === 'included').length), components: review.components, matrix: review.matrix, signalSource: review.signalSource, overBudget: review.settings.overBudget },
    budgetUnits: views,
    ownUnitIds: own.map(unit => unit.id),
    rows,
    goals,
  };
});

/** The reviews the viewer plans in (planning to approved), for My team. */
export const myWorksheets = defineQuery('compensation.myWorksheets', async (ctx, input: { state?: ReviewState }): Promise<ReviewSummary[]> => {
  if (!ctx.can(PLAN)) return [];
  const person = await linkedPersonOf(ctx);
  if (person === null) return [];
  const rows = await ctx.tx.select().from(compensationReview).where(and(eq(compensationReview.organizationId, ctx.organization.id), inArray(compensationReview.state, ['planning', 'calibration', 'in_approval', 'approved'])));
  const out: ReviewSummary[] = [];
  for (const review of rows) {
    const units = await budgetUnitsOf(ctx, review.id);
    if (units.some(unit => unit.plannerPersonId === person) && (!input.state || review.state === input.state)) out.push(summaryOf(review, 0));
  }
  return out;
});

export interface LetterView {
  readonly id: Id;
  readonly participantId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly html?: string;
  readonly documentId: Id | null;
  readonly deliveredAt: string | null;
  readonly hidden: readonly string[];
}

/** The letters of a review: generated at approval, delivered when the row lands. */
export const reviewLetters = defineQuery('compensation.reviewLetters', async (ctx, input: { id: Id }): Promise<LetterView[]> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id);
  if (!(await covered(ctx))(review)) throw notFound('compensation_review');
  const letter = compensationReviewLetter;
  type LetterRead = { id: Id; participantId: Id; personId: Id; html?: string; documentId: Id | null; deliveredAt: string | null; accessHidden: readonly string[] };
  const rows = await readWithAccess<LetterRead>(ctx, {
    capability: MANAGE,
    subjectKind: participantKind,
    subject: { person: letter.personId, relationship: letter.relationshipId, legalEntity: letter.legalEntityId, resource: { kind: 'compensation_review', column: letter.reviewId } },
    tables: [letter],
    describe: { review: review.id },
    query: ({ where, select }) => ctx.tx.select({ id: letter.id, participantId: letter.participantId, personId: letter.personId, html: letter.html, documentId: letter.documentId, deliveredAt: letter.deliveredAt, ...select })
      .from(letter)
      .where(and(eq(letter.organizationId, ctx.organization.id), eq(letter.reviewId, review.id), where)) as unknown as Promise<readonly LetterRead[]>,
  });
  const ids = [...new Set(rows.flatMap(row => row.personId === undefined ? [] : [row.personId]))];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'sort' }) : new Map<Id, string>();
  return rows.flatMap(({ accessHidden, ...row }) => {
    const { personId, participantId, documentId, deliveredAt } = row;
    if (personId === undefined || participantId === undefined || documentId === undefined || deliveredAt === undefined) return [];
    return [{ ...row, personId, participantId, documentId, deliveredAt: deliveredAt ? String(deliveredAt) : null, name: names.get(personId) ?? '', hidden: accessHidden }];
  });
});

export type ReviewOutcome
  = | { readonly status: 'not_in_review' }
    | { readonly status: 'not_released'; readonly landing: LandingState }
    | { readonly status: 'excluded' }
    | { readonly status: 'unchanged' }
    | {
      readonly status: 'landed';
      readonly movementId: Id;
      readonly effectiveDate: LocalDate;
      readonly newAmount: string;
      readonly currency: string | null;
      readonly newJobId: Id | null;
    };

/** What a review decided for a relationship, once it landed; amounts only then. No access projection: the caller decides. */
export const reviewOutcome = defineQuery('compensation.reviewOutcome', async (ctx, input: { relationshipId: Id; reviewId: Id }): Promise<ReviewOutcome> => {
  const review = await findReview(ctx, input.reviewId).catch(() => null);
  if (!review) return { status: 'not_in_review' };
  const [row] = (await participantsOf(ctx, review.id)).filter(item => item.relationshipId === input.relationshipId);
  if (!row) return { status: 'not_in_review' };
  if (row.state === 'excluded' || row.landing === 'excluded') return { status: 'excluded' };
  if (row.landing === 'unchanged') return { status: 'unchanged' };
  if (row.landing !== 'landed' || !row.movementId || !row.newAmount) return { status: 'not_released', landing: row.landing };
  return { status: 'landed', movementId: row.movementId, effectiveDate: review.effectiveDate, newAmount: row.newAmount, currency: row.currency, newJobId: row.newJobId };
});
