import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { covers, linkedPersonOf, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { UNKNOWN, people } from '../../../kernel/people-port';
import { Money, Rate, Ratio, currency, roundingPolicy } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { getJob, occupationGroups } from '../../org';
import { type PayEquityAggregateView, factsMany, protectedAggregate, traitsMany } from '../../people';
import { seedReviewAdjustments } from '../reviews';
import { payFacts, positionInRange, readCompensationSettings } from '../structures';
import { resolveCohorts } from './domain/cohorts';
import { EQUITY_RUN, equityError } from './reports';
import {
  compensationEquityAnalysisVersion as analysis, compensationEquityCohortAssessment as assessment,
  compensationEquityRun as run, compensationEquityRunPublication as publication,
  compensationPayInformationRequest as information,
} from './schema';

const VIEW = 'huvela.pay_equity.view';
const OUTLIERS = 'huvela.pay_equity.outliers';
export const equityAnalysisKind = defineSubjectKind('compensation_equity_analysis');
export const equityRunKind = defineSubjectKind('compensation_equity_run');
export const payInformationRequestKind = defineSubjectKind('compensation_pay_information_request');
export const equityRunReleased = defineEventType('compensation.equityRun.released.v1', z.object({ runId: Id.schema }));
type Analysis = typeof analysis.$inferSelect;
type Run = typeof run.$inferSelect;
type Indicator = PayEquityAggregateView['cells'][number] & { meanGap: string | null; medianGap: string | null };

export interface RunSnapshot {
  readonly measuredAt: Instant;
  readonly axis: ReturnType<typeof resolveCohorts>['axis'];
  readonly structureVersions: readonly Id[];
  readonly cells: readonly Indicator[];
}

export interface EquitySpec {
  readonly legalEntityId: Id;
  readonly title: string;
  readonly referenceOn: LocalDate;
  readonly currency: string;
  readonly reference: 'female' | 'male';
  readonly minimum?: number;
  readonly factor?: 'establishment' | null;
}

const scope = (legalEntityId: Id) => ({ legalEntityIds: [legalEntityId] });
const subject = (row: Run) => ({ kind: equityRunKind, id: row.id, legalEntityId: row.legalEntityId });
const round = roundingPolicy({ mode: 'half_even', scale: 4, point: 'equity_gap' });
const units = (amount: string) => BigInt(`${amount.split('.')[0]}${(amount.split('.')[1] ?? '').padEnd(4, '0')}`);
const missing = () => new HuvelaError('not_found', { message: 'No equity record in scope' });

async function requireAccess(ctx: OperationContext, legalEntityId: Id, capability: typeof EQUITY_RUN | typeof VIEW | typeof OUTLIERS) {
  const classes = capability === VIEW ? [] as const : capability === OUTLIERS ? ['compensation_planning'] as const : ['compensation'] as const;
  if (!await covers(ctx, { capability, classes, scope: scope(legalEntityId) })) throw new HuvelaError('no_access', { message: 'Equity requires a Grant over the entire Legal Entity' });
}

async function analysisById(ctx: OperationContext, id: Id): Promise<Analysis> {
  const [row] = await ctx.tx.select().from(analysis).where(and(eq(analysis.organizationId, ctx.organization.id), eq(analysis.id, id))).limit(1);
  if (!row) throw missing();
  await requireAccess(ctx, row.legalEntityId, EQUITY_RUN);
  return row;
}

export const saveAnalysis = defineCommand('compensation.saveEquityAnalysis', async (ctx, input: EquitySpec & { analysisId?: Id }) => {
  await requireAccess(ctx, input.legalEntityId, EQUITY_RUN);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const title = input.title.trim();
  const minimum = Math.max(input.minimum ?? 5, (await readCompensationSettings(ctx)).minimum);
  const referenceOn = LocalDate.parse(input.referenceOn);
  if (!title || title.length > 200 || entity.currency !== input.currency || !['female', 'male'].includes(input.reference)
    || (input.minimum !== undefined && (!Number.isSafeInteger(input.minimum) || input.minimum < 3 || input.minimum > 1000)) || referenceOn > today(ctx.clock, TimeZone.utc)) throw equityError('analysis_spec');
  const analysisId = input.analysisId ?? newId();
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`compensation:equity:${ctx.organization.id}:${analysisId}`}, 0))`);
  const [previous] = await ctx.tx.select().from(analysis).where(and(eq(analysis.organizationId, ctx.organization.id), eq(analysis.analysisId, analysisId)))
    .orderBy(desc(analysis.revision)).limit(1);
  if (input.analysisId && (!previous || previous.legalEntityId !== input.legalEntityId)) throw missing();
  ctx.expectVersion(previous?.revision ?? 0);
  const [row] = await ctx.tx.insert(analysis).values({ organizationId: ctx.organization.id, analysisId, legalEntityId: entity.id,
    revision: (previous?.revision ?? 0) + 1, title, referenceOn, currency: entity.currency, minimum, reference: input.reference, factor: input.factor ?? null }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.equity_analysis.saved', subject: { kind: equityAnalysisKind, id: analysisId, legalEntityId: entity.id },
    changes: [{ table: analysis, id: row!.id, fields: [analysis.title, analysis.referenceOn, analysis.reference, analysis.minimum] }] });
  return { analysisId, versionId: row!.id, version: row!.revision };
});

async function payRows(ctx: OperationContext, spec: Analysis) {
  const on = spec.referenceOn;
  const list = (await people(ctx).relationshipFacts(ctx, { on, predicates: [{ kind: 'legal_entity', values: [spec.legalEntityId] }] }))
    .filter(row => row.kind === 'employee')
    .sort((a, b) => a.start.localeCompare(b.start) || a.relationshipId.localeCompare(b.relationshipId));
  const traits = await traitsMany(ctx, { relationshipIds: list.map(row => row.relationshipId), date: on });
  const byPerson = new Map<Id, (typeof list)[number]>();
  for (const row of list) if (traits.get(row.relationshipId)?.countsAsHeadcount && !byPerson.has(row.personId)) byPerson.set(row.personId, row);
  const population = [...byPerson.values()];
  const relationshipIds = population.map(row => row.relationshipId);
  const positions = new Map((await positionInRange(ctx, { relationshipIds, date: on })).map(row => [row.relationshipId, row]));
  const port = payFacts();
  if (port.status === 'unsupported') throw equityError('pay_unavailable');
  const fallback = await port.port.referencePay(ctx, { relationshipIds, date: on, measure: 'base_only' });
  const terms = await factsMany(ctx, { relationshipIds, date: on, groups: ['contract_terms'] });
  const jobIds = [...new Set(population.flatMap(({ jobId }) => jobId && jobId !== UNKNOWN ? [jobId] : []))];
  const jobs = new Map(await Promise.all(jobIds.map(async id => [id, (await getJob(ctx, { id, on })).current] as const)));
  const occupations = await occupationGroups(ctx, { jobIds, date: on, legalEntityId: spec.legalEntityId });
  const cohort = resolveCohorts(population.map((row) => {
    const range = positions.get(row.relationshipId)?.range;
    const job = row.jobId === UNKNOWN ? null : row.jobId;
    const data = job ? jobs.get(job) : null;
    return { grade: range?.status === 'found' ? range.grade.code : null, job: job ? data?.code ?? job : null,
      familyLevel: data?.familyId && data.levelId ? `${data.familyId}:${data.levelId}` : null, occupation: job ? occupations.get(job)?.code ?? null : null };
  }));
  const rows = population.flatMap((row, index) => {
    const position = positions.get(row.relationshipId);
    const pay = position?.pay;
    const base = fallback.get(row.relationshipId);
    const contract = terms.get(row.relationshipId)?.groups.contract_terms;
    const fte = contract?.state === 'known' && contract.value && typeof contract.value === 'object' && 'fullTimeEquivalent' in contract.value
      ? contract.value.fullTimeEquivalent
      : null;
    const fallbackAmount = base?.status === 'known' && base.currency === spec.currency && base.basis === 'monthly' && base.arrangement !== 'commission_only'
      && typeof fte === 'string' && units(fte) > 0n
      ? Money.parse(base.amount, spec.currency).times(Ratio.of(10_000n, units(fte))).round(round).toDecimalString()
      : null;
    const amount = pay?.status === 'measured' && pay.contractual.currency === spec.currency && position?.range.status === 'found' && position.range.basis === 'monthly'
      ? pay.referencePay
      : fallbackAmount;
    if (!amount || !Money.parse(amount, spec.currency).isPositive()) return [];
    return [{ relationshipId: row.relationshipId, personId: row.personId, jobId: row.jobId === UNKNOWN ? null : row.jobId,
      cohortKey: cohort.keys[index] ?? 'unmapped', factorKey: spec.factor === 'establishment' && row.establishmentId !== UNKNOWN ? row.establishmentId : null, amount,
      compaRatio: pay?.status === 'measured' ? pay.compaRatio : null, serviceFrom: row.serviceFrom }];
  });
  const structureVersions = [...new Set([...positions.values()].flatMap(({ range }) => range.status === 'found' ? [range.structureVersionId] : []))].sort();
  return { axis: cohort.axis, structureVersions, rows };
}

function gap(reference: string, other: string): string | null {
  const base = units(reference);
  return base === 0n ? null : Rate.of(Ratio.of(base - units(other), base)).round(round).toDecimalString();
}

function indicators(cells: PayEquityAggregateView['cells']): Indicator[] {
  return cells.map(cell => ({ ...cell,
    meanGap: cell.reference && cell.comparison ? gap(cell.reference.mean, cell.comparison.mean) : null,
    medianGap: cell.reference && cell.comparison ? gap(cell.reference.median, cell.comparison.median) : null }));
}

async function compute(ctx: OperationContext, spec: Analysis) {
  const pay = await payRows(ctx, spec);
  const sealed = await protectedAggregate(ctx, { purpose: 'pay_equity', dimension: 'sex_in_documents', on: spec.referenceOn,
    legalEntityId: spec.legalEntityId, minimum: Math.max(spec.minimum, (await readCompensationSettings(ctx)).minimum), reference: spec.reference, currency: spec.currency, rows: pay.rows });
  return { sealed, snapshot: { measuredAt: ctx.clock.now(), axis: pay.axis, structureVersions: pay.structureVersions, cells: indicators(sealed.cells) } };
}

export const equityPreview = defineCommand('compensation.equityPreview', async (ctx, input: { analysisVersionId: Id }) => {
  const spec = await analysisById(ctx, input.analysisVersionId);
  return (await compute(ctx, spec)).snapshot;
});

export const runAnalysis = defineCommand('compensation.runEquityAnalysis', async (ctx, input: { analysisVersionId: Id }) => {
  const spec = await analysisById(ctx, input.analysisVersionId);
  const { sealed, snapshot } = await compute(ctx, spec);
  const [row] = await ctx.tx.insert(run).values({ organizationId: ctx.organization.id, analysisVersionId: spec.id, legalEntityId: spec.legalEntityId,
    releaseId: sealed.id, populationHash: sealed.populationHash, populationCount: sealed.count, snapshot }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.equity_run.computed', subject: subject(row!),
    changes: [{ table: run, id: row!.id, fields: [run.snapshot, run.populationHash, run.analysisVersionId] }] });
  return { id: row!.id, snapshot };
});

export async function runById(ctx: OperationContext, id: Id, capability: typeof EQUITY_RUN | typeof VIEW | typeof OUTLIERS = EQUITY_RUN) {
  const [row] = await ctx.tx.select().from(run).where(and(eq(run.organizationId, ctx.organization.id), eq(run.id, id))).limit(1);
  if (!row) throw missing();
  await requireAccess(ctx, row.legalEntityId, capability);
  return row;
}

const releaseOf = async (ctx: OperationContext, id: Id) => (await ctx.tx.select({ releasedAt: publication.createdAt }).from(publication)
  .where(and(eq(publication.organizationId, ctx.organization.id), eq(publication.runId, id))).limit(1))[0] ?? null;

export const equityRun = defineQuery('compensation.equityRun', async (ctx, input: { runId: Id }) => {
  const row = await runById(ctx, input.runId, VIEW);
  const release = await releaseOf(ctx, row.id);
  if (!release) await requireAccess(ctx, row.legalEntityId, EQUITY_RUN);
  return { id: row.id, analysisVersionId: row.analysisVersionId, snapshot: row.snapshot, releasedAt: release?.releasedAt ?? null };
});

export const equityRuns = defineQuery('compensation.equityRuns', async (ctx, input: { legalEntityId?: Id; from?: LocalDate; to?: LocalDate }) => {
  const grants = await scopesOf(ctx, { capability: VIEW });
  return ctx.tx.select({ id: run.id, title: analysis.title, referenceOn: analysis.referenceOn, releasedAt: publication.createdAt })
    .from(run).innerJoin(publication, and(eq(publication.organizationId, run.organizationId), eq(publication.runId, run.id)))
    .innerJoin(analysis, and(eq(analysis.organizationId, run.organizationId), eq(analysis.id, run.analysisVersionId)))
    .where(and(eq(run.organizationId, ctx.organization.id), grants.where({ legalEntity: run.legalEntityId }),
      input.legalEntityId ? eq(run.legalEntityId, input.legalEntityId) : undefined,
      input.from ? gte(analysis.referenceOn, input.from) : undefined,
      input.to ? lte(analysis.referenceOn, input.to) : undefined))
    .orderBy(desc(publication.createdAt), desc(run.id)).limit(100);
});

export const releaseRun = defineCommand('compensation.releaseEquityRun', async (ctx, input: { runId: Id }) => {
  const row = await runById(ctx, input.runId);
  const [saved] = await ctx.tx.insert(publication).values({ organizationId: ctx.organization.id, runId: row.id })
    .onConflictDoNothing({ target: [publication.organizationId, publication.runId] }).returning();
  if (!saved) throw equityError('run_released');
  await recordAuditEvent(ctx, { action: 'compensation.equity_run.released', subject: subject(row), changes: [{ table: publication, id: saved.id, fields: [publication.runId] }] });
  await publish(ctx, equityRunReleased, { subject: { kind: equityRunKind, id: row.id }, legalEntityId: row.legalEntityId, data: { runId: row.id } });
  return { id: row.id, releasedAt: saved.createdAt };
});

const OUTCOMES = ['context_recorded', 'remediation_required', 'inconclusive'] as const;
const REASONS = ['tenure', 'time_in_job', 'performance', 'location', 'hire_timing', 'red_circle', 'collective_agreement', 'under_review', 'unexplained'] as const;
export const assessCohort = defineCommand('compensation.assessEquityCohort', async (ctx, input: {
  runId: Id; cohortKey: string; outcome: (typeof OUTCOMES)[number]; reason: (typeof REASONS)[number]; evidence?: string | null;
}) => {
  const row = await runById(ctx, input.runId);
  if (!row.snapshot.cells.some(cell => cell.group === input.cohortKey && cell.band === null && cell.state === 'shown')) throw equityError('cohort_suppressed');
  if (!OUTCOMES.includes(input.outcome) || !REASONS.includes(input.reason) || (input.evidence?.length ?? 0) > 2000) throw equityError('assessment_invalid');
  const [saved] = await ctx.tx.insert(assessment).values({ organizationId: ctx.organization.id, runId: row.id, cohortKey: input.cohortKey,
    outcome: input.outcome, reason: input.reason, evidence: input.evidence?.trim() || null }).returning({ id: assessment.id });
  await recordAuditEvent(ctx, { action: 'compensation.equity_cohort.assessed', subject: subject(row), changes: [{ table: assessment, id: saved!.id, fields: [assessment.outcome, assessment.reason] }] });
  return saved!;
});

/** Common pay uplift is post-processing of disclosed figures. Individual probes cannot reveal group membership. */
export const simulate = defineQuery('compensation.simulateEquityRun', async (ctx, input: { runId: Id; monthlyIncrease: string }) => {
  const row = await runById(ctx, input.runId);
  const spec = await analysisById(ctx, row.analysisVersionId);
  const increase = Money.parse(input.monthlyIncrease, spec.currency);
  if (increase.isNegative()) throw equityError('analysis_spec');
  const add = (amount: string) => Money.parse(amount, spec.currency).plus(increase).round(round).toDecimalString();
  return { before: row.snapshot.cells, after: indicators(row.snapshot.cells.map(cell => ({ ...cell,
    reference: cell.reference && { ...cell.reference, mean: add(cell.reference.mean), median: add(cell.reference.median) },
    comparison: cell.comparison && { ...cell.comparison, mean: add(cell.comparison.mean), median: add(cell.comparison.median) },
  }))) };
});

async function protectedBlindRows(ctx: OperationContext, row: Run) {
  const spec = await analysisById(ctx, row.analysisVersionId);
  const { rows } = await payRows(ctx, spec);
  const cohorts = new Map<string, Money[]>();
  for (const item of rows) cohorts.set(item.cohortKey, [...(cohorts.get(item.cohortKey) ?? []), Money.parse(item.amount, spec.currency)]);
  return rows.flatMap(({ amount, ...item }) => {
    const cohort = cohorts.get(item.cohortKey) ?? [];
    if (cohort.length < spec.minimum) return [];
    const ranked = [...cohort].sort((a, b) => a.compare(b));
    const median = ranked[Math.floor((ranked.length - 1) / 2)]!.plus(ranked[Math.floor(ranked.length / 2)]!).times(Ratio.of(1, 2));
    const medianValue = median.round(round).toDecimalString();
    const distance = Money.parse(amount, spec.currency).minus(median).round(round);
    const threshold = median.times(Rate.percent('20'));
    if (distance.compare(threshold) < 0 && distance.compare(threshold.negate()) > 0) return [];
    return [{ ...item, amount, median: medianValue, distance: distance.toDecimalString(), currency: currency(spec.currency).code }];
  });
}

export const equityOutliers = defineQuery('compensation.equityOutliers', async (ctx, input: { runId: Id }) => {
  const row = await runById(ctx, input.runId, OUTLIERS);
  const entries = await protectedBlindRows(ctx, row);
  const names = await people(ctx).displayNames(ctx, { personIds: entries.map(entry => entry.personId), purpose: 'everyday' });
  return entries.map(({ personId, ...entry }) => ({ ...entry, displayName: names.get(personId) ?? null }));
});

export const seedAdjustments = defineCommand('compensation.seedEquityAdjustments', async (ctx, input: {
  runId: Id; reviewId: Id; adjustments: readonly { participantId: Id; relationshipId: Id; version: number; percent: string }[];
}) => {
  const row = await runById(ctx, input.runId, OUTLIERS);
  const allowed = new Set((await protectedBlindRows(ctx, row)).map(({ relationshipId }) => relationshipId));
  if (input.adjustments.some(adjustment => !allowed.has(adjustment.relationshipId))) throw equityError('adjustment_scope');
  return seedReviewAdjustments(ctx, input);
});

export type InformationAnswer
  = | { readonly state: 'unavailable'; readonly reason: 'suppressed' | 'no_comparable_data' }
    | { readonly state: 'answered'; readonly runId: Id; readonly currency: string; readonly ownPay: string; readonly cohort: Indicator };

export const requestPayInformation = defineCommand('compensation.requestPayInformation', async (ctx, input: { relationshipId: Id }) => {
  const relationship = await people(ctx).employment(ctx, input);
  if (!ctx.can('huvela.self.use') || !relationship || relationship.personId !== await linkedPersonOf(ctx)) throw missing();
  const [row] = await ctx.tx.insert(information).values({ organizationId: ctx.organization.id, relationshipId: relationship.relationshipId,
    legalEntityId: relationship.legalEntityId }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.pay_information.requested', subject: { kind: payInformationRequestKind, id: row!.id, legalEntityId: row!.legalEntityId },
    changes: [{ table: information, id: row!.id, fields: [information.relationshipId] }] });
  return { id: row!.id, version: row!.version };
});

export const answerInformationRequest = defineCommand('compensation.answerPayInformationRequest', async (ctx, input: {
  requestId: Id; runId?: Id; unavailable?: 'suppressed' | 'no_comparable_data';
}) => {
  const [row] = await ctx.tx.select().from(information).where(and(eq(information.organizationId, ctx.organization.id), eq(information.id, input.requestId))).limit(1).for('update');
  if (!row) throw missing();
  await requireAccess(ctx, row.legalEntityId, EQUITY_RUN);
  ctx.expectVersion(row.version);
  if (row.answer) throw equityError('information_answered');
  let answer: InformationAnswer;
  if (input.runId && !input.unavailable) {
    const source = await runById(ctx, input.runId);
    if (source.legalEntityId !== row.legalEntityId || !await releaseOf(ctx, source.id)) throw missing();
    const spec = await analysisById(ctx, source.analysisVersionId);
    const { rows } = await payRows(ctx, spec);
    const own = rows.find(({ relationshipId }) => relationshipId === row.relationshipId);
    const cohort = own && source.snapshot.cells.find(cell => cell.group === own.cohortKey && cell.band === null && cell.state === 'shown');
    answer = own && cohort
      ? { state: 'answered', runId: source.id, currency: spec.currency, ownPay: own.amount, cohort }
      : { state: 'unavailable', reason: own ? 'suppressed' : 'no_comparable_data' };
  }
  else if (!input.runId && (input.unavailable === 'suppressed' || input.unavailable === 'no_comparable_data')) answer = { state: 'unavailable', reason: input.unavailable };
  else throw equityError('information_answer');
  await ctx.tx.update(information).set({ answer, version: row.version + 1 }).where(and(eq(information.organizationId, ctx.organization.id), eq(information.id, row.id)));
  await recordAuditEvent(ctx, { action: 'compensation.pay_information.answered', subject: { kind: payInformationRequestKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: information, id: row.id, fields: [information.answer] }] });
  return { id: row.id, version: row.version + 1, answer };
});
