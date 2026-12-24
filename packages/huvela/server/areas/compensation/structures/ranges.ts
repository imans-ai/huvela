/**
 * The one read of pay guidance: `rangeFor` finds the Pay Range that applies to a relationship, or
 * to a proposed hire before any relationship exists, on a date; and `positionInRange` measures
 * Reference Pay against it. A missing range is `none` with the reason (`not_configured`,
 * `no_mapping`, `currency_mismatch`, `kind_not_covered`), never zero and never an error; a missing
 * pay is `pay_unsupported` or `pay_missing`.
 *
 * `rangeFor` and `positionInRange` are the reads other areas bind to: like `people`'s reads they
 * run no access projection, because the calling area decides access for its own subject. The
 * screens read through `myRange` and `teamPay`, which apply the range audiences of each structure:
 * `own_range` for the person, `managers_for_reports` for a line manager, `everyone`.
 */
import { accessContext } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { listJobs } from '../../org';
import { normalise, positionOf } from './domain/measure';
import { type Placement, covers, kindsOf, resolve } from './domain/scope';
import { allGrades, gradesOfJobs } from './grades';
import { type ReferencePayReading, payFacts } from './ports';
import type { PayBasis, RangeAudience, ReferenceMeasure, StepContent, StepEnforcement, StructureScope } from './schema';
import { allStructures, contentsOn } from './structures';
import { type RangeSubject, subjectsOf } from './subjects';

export type NoRangeReason = 'not_configured' | 'no_mapping' | 'currency_mismatch' | 'kind_not_covered';

export interface RangeFound {
  readonly status: 'found';
  readonly structureId: Id;
  readonly structureCode: string;
  readonly structureName: string;
  readonly structureVersionId: Id;
  readonly currency: string;
  readonly basis: PayBasis;
  readonly referenceWeeklyHours: string;
  readonly measure: ReferenceMeasure;
  readonly audiences: readonly RangeAudience[];
  readonly grade: { readonly id: Id; readonly code: string; readonly name: string };
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  readonly steps: readonly StepContent[];
  readonly stepEnforcement: StepEnforcement;
  /** The Step of the person's Pay Placement, or `null`. */
  readonly step: string | null;
  /** Whether the grade is the placement's exceptional grade rather than the Job's. */
  readonly gradeOverridden: boolean;
}

export type RangeAnswer = RangeFound | { readonly status: 'none'; readonly reason: NoRangeReason };

/** A proposed hire: where and as what someone would work, before a relationship exists (offers). */
export interface ProposedHire {
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly workLocationId?: Id | null;
  readonly kind: string;
  readonly jobId: Id;
  readonly weeklyHours?: string | null;
}

/** Kinds that never get a range. */
const NEVER_RANGED = new Set(['contractor', 'external_worker']);

const NOT_CONFIGURED: RangeAnswer = { status: 'none', reason: 'not_configured' };

/** The structures that may apply on a date, each with its content then. */
async function candidatesOn(ctx: OperationContext, date: LocalDate) {
  const structures = (await allStructures(ctx)).filter(row => row.retiredOn === null || date < row.retiredOn);
  const contents = await contentsOn(ctx, structures.map(row => row.id), date);
  return structures.flatMap((row) => {
    const content = contents.get(row.id);
    return content ? [{ id: row.id as string, scope: row.scope, item: { row, content } }] : [];
  });
}

/**
 * Why no structure applies to a placement: `kind_not_covered` when one would cover the place but
 * not the kind (or the kind never gets a range), `not_configured` when none covers the place.
 */
function noStructureReason(candidates: readonly { readonly scope: StructureScope }[], placement: Placement): RangeAnswer {
  const placeCovered = candidates.some(candidate => covers(candidate.scope, { ...placement, kind: kindsOf(candidate.scope)[0] ?? 'employee' }));
  return placeCovered ? { status: 'none', reason: 'kind_not_covered' } : NOT_CONFIGURED;
}

/**
 * The range of each subject on a date. The grade is the Job's (the Legal Entity's mapping winning),
 * unless the subject's Pay Placement names an exceptional grade that exists; the Step is the
 * placement's. Internal to the group: the review reads it for a proposal's own values.
 */
export async function answerFor(ctx: OperationContext, subjects: readonly RangeSubject[], date: LocalDate): Promise<Map<string, RangeAnswer>> {
  const candidates = await candidatesOn(ctx, date);
  const grades = new Map((await allGrades(ctx)).map(grade => [grade.id, grade]));
  const out = new Map<string, RangeAnswer>();
  const byEntity = new Map<Id, RangeSubject[]>();
  for (const subject of subjects) {
    if (NEVER_RANGED.has(subject.placement.kind)) {
      out.set(subject.key, { status: 'none', reason: 'kind_not_covered' });
      continue;
    }
    const entity = subject.placement.legalEntityId as Id;
    byEntity.set(entity, [...(byEntity.get(entity) ?? []), subject]);
  }
  for (const [legalEntityId, group] of byEntity) {
    const jobIds = group.flatMap(subject => (subject.jobId ? [subject.jobId] : []));
    const mapped = await gradesOfJobs(ctx, { jobIds, legalEntityId, date });
    for (const subject of group) {
      const found = resolve(candidates, subject.placement);
      if (found.status !== 'found') {
        out.set(subject.key, found.status === 'none' ? noStructureReason(candidates, subject.placement) : NOT_CONFIGURED);
        continue;
      }
      const override = subject.payPlacement?.gradeOverride ? grades.get(subject.payPlacement.gradeOverride.gradeId as Id) : undefined;
      const mappedGrade = subject.jobId ? mapped.get(subject.jobId) : undefined;
      const grade = override ? { gradeId: override.id } : mappedGrade;
      const gradeRow = grade ? grades.get(grade.gradeId) : undefined;
      if (!grade || !gradeRow) {
        out.set(subject.key, { status: 'none', reason: 'no_mapping' });
        continue;
      }
      const { row, content } = found.winner.item;
      const range = content.content.ranges.find(item => item.gradeId === grade.gradeId);
      if (!range) {
        out.set(subject.key, NOT_CONFIGURED);
        continue;
      }
      out.set(subject.key, {
        status: 'found',
        structureId: row.id,
        structureCode: row.code,
        structureName: row.name,
        structureVersionId: content.versionId,
        currency: row.currency,
        basis: row.basis,
        referenceWeeklyHours: row.referenceWeeklyHours,
        measure: row.referenceMeasure,
        audiences: row.audiences,
        grade: { id: gradeRow.id, code: gradeRow.code, name: gradeRow.name },
        min: range.min,
        midpoint: range.midpoint,
        max: range.max,
        steps: range.steps,
        stepEnforcement: row.stepEnforcement,
        step: subject.payPlacement?.stepCode ?? null,
        gradeOverridden: override !== undefined,
      });
    }
  }
  return out;
}

/**
 * The range of many relationships on a date (batched). Relationships that do not exist are absent.
 * Runs no access projection: the calling area decides access for its own subject.
 */
export const rangesFor = defineQuery('compensation.rangesFor', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, RangeAnswer>> => {
  const subjects = await subjectsOf(ctx, input.relationshipIds, input.date);
  const answers = await answerFor(ctx, [...subjects.values()], input.date);
  return new Map([...subjects.keys()].map(id => [id, answers.get(id) ?? NOT_CONFIGURED]));
});

/**
 * The range that applies on a date to a relationship, or to a proposed hire: the structure whose
 * scope contains the place and kind, the grade of the Job there (the Legal Entity's mapping winning
 * over the Organization's), and that grade's range; or `none` with the reason.
 */
export const rangeFor = defineQuery('compensation.rangeFor', async (ctx, input: { subject: { relationshipId: Id } | { proposedHire: ProposedHire }; date: LocalDate }): Promise<RangeAnswer> => {
  if ('relationshipId' in input.subject) {
    const found = (await rangesFor(ctx, { relationshipIds: [input.subject.relationshipId], date: input.date })).get(input.subject.relationshipId);
    return found ?? NOT_CONFIGURED;
  }
  const hire = input.subject.proposedHire;
  const subject: RangeSubject = {
    key: 'proposed',
    placement: { legalEntityId: hire.legalEntityId, establishmentId: hire.establishmentId ?? null, workLocationId: hire.workLocationId ?? null, kind: hire.kind },
    jobId: hire.jobId,
    weeklyHours: hire.weeklyHours ?? null,
    personId: null,
    payPlacement: null,
  };
  return (await answerFor(ctx, [subject], input.date)).get('proposed') ?? NOT_CONFIGURED;
});

/**
 * Why no position was computed: no area answers pay yet, no pay recorded, commission-only pay (no
 * compa-ratio), no range, a different currency, no weekly hours for the FTE, or an hourly
 * comparison without a monthly divisor.
 */
export type PayReadingState = 'pay_unsupported' | 'pay_missing' | 'commission_only' | 'no_range' | 'currency_mismatch' | 'no_hours' | 'no_divisor';

export interface PositionAnswer {
  readonly relationshipId: Id;
  readonly range: RangeAnswer;
  /** `measured` with the figures, or why none could be computed. */
  readonly pay:
    | {
      readonly status: 'measured';
      /** The contractual amount and its basis, and the normalised Reference Pay at FTE in the structure's basis. */
      readonly contractual: { readonly amount: string; readonly currency: string; readonly basis: PayBasis };
      readonly referencePay: string;
      readonly fteFactor: string;
      readonly compaRatio: string | null;
      readonly rangePosition: string | null;
      readonly belowMinimum: boolean;
      readonly aboveMaximum: boolean;
      readonly stepCode: string | null;
    }
    | { readonly status: PayReadingState };
}

/**
 * Reference Pay, compa-ratio, Range Position and Step for many relationships on a date, computed on
 * read and never stored. Until the payroll area registers `payFacts`, every answer's pay is
 * `pay_unsupported`.
 */
export const positionInRange = defineQuery('compensation.positionInRange', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<readonly PositionAnswer[]> => {
  const subjects = await subjectsOf(ctx, input.relationshipIds, input.date);
  const ranges = await answerFor(ctx, [...subjects.values()], input.date);
  const facts = payFacts();
  const structures = new Map((await allStructures(ctx)).map(row => [row.id, row]));
  const ids = [...subjects.keys()];
  const byMeasure = new Map<ReferenceMeasure, Id[]>();
  for (const id of ids) {
    const range = ranges.get(id);
    const measure = range?.status === 'found' ? range.measure : 'base_only';
    byMeasure.set(measure, [...(byMeasure.get(measure) ?? []), id]);
  }
  const readings = new Map<Id, ReferencePayReading>();
  if (facts.status === 'supported') {
    for (const [measure, group] of byMeasure) {
      for (const [id, reading] of await facts.port.referencePay(ctx, { relationshipIds: group, date: input.date, measure })) readings.set(id, reading);
    }
  }
  return ids.map((id) => {
    const range: RangeAnswer = ranges.get(id) ?? NOT_CONFIGURED;
    if (facts.status === 'unsupported') return { relationshipId: id, range, pay: { status: 'pay_unsupported' } };
    const reading = readings.get(id);
    if (!reading || reading.status === 'missing') return { relationshipId: id, range, pay: { status: 'pay_missing' } };
    if (reading.arrangement === 'commission_only') return { relationshipId: id, range, pay: { status: 'commission_only' } };
    if (range.status !== 'found') return { relationshipId: id, range, pay: { status: 'no_range' } };
    const structure = structures.get(range.structureId)!;
    const normalised = normalise(
      { amount: reading.amount, currency: reading.currency, basis: reading.basis, weeklyHours: subjects.get(id)?.weeklyHours ?? null },
      structure,
    );
    if (normalised.status === 'unavailable') return { relationshipId: id, range, pay: { status: normalised.reason } };
    const position = positionOf(normalised.amount, { gradeId: range.grade.id, min: range.min, midpoint: range.midpoint, max: range.max, steps: range.steps });
    return {
      relationshipId: id,
      range,
      pay: {
        status: 'measured',
        contractual: { amount: reading.amount, currency: reading.currency, basis: reading.basis },
        referencePay: normalised.amount,
        fteFactor: normalised.fteFactor,
        ...position,
      },
    };
  });
});

// --------------------------------------------------------------------------------------------- The
// screens' reads, with the range audiences applied (ADR 0061)

/** A range as a screen may show it: the figures only when the audience allows. */
export type RangeShown
  = | { readonly status: 'shown'; readonly range: RangeFound }
    | { readonly status: 'not_shared' }
    | { readonly status: 'none'; readonly reason: NoRangeReason };

/** Whether a structure's audiences open its ranges to a viewer who stands in one of `allowed`. */
function shown(answer: RangeAnswer, allowed: readonly RangeAudience[]): RangeShown {
  if (answer.status === 'none') return answer;
  return answer.audiences.some(audience => allowed.includes(audience)) ? { status: 'shown', range: answer } : { status: 'not_shared' };
}

/** What the person themself stands as: `own_range`, and `everyone`. */
const SELF_AUDIENCES: readonly RangeAudience[] = ['own_range', 'everyone'];
/** What a line manager stands as for a direct report: `managers_for_reports`, and `everyone`. */
const MANAGER_AUDIENCES: readonly RangeAudience[] = ['managers_for_reports', 'everyone'];

/** For a prospective Job, only the organization-wide audience has been promised. */
export const disclosedJobRange = defineQuery('compensation.disclosedJobRange', async (ctx, input: { relationshipId: Id; jobId: Id; date: LocalDate }) => {
  const access = await accessContext(ctx);
  workersOnly(access.stage);
  if (!access.relationshipIds.includes(input.relationshipId)) return null;
  const subject = (await subjectsOf(ctx, [input.relationshipId], input.date)).get(input.relationshipId);
  if (!subject) return null;
  const target = input.jobId === subject.jobId ? subject : { ...subject, jobId: input.jobId, payPlacement: null };
  const answer = (await answerFor(ctx, [target], input.date)).get(target.key) ?? NOT_CONFIGURED;
  const shared = shown(answer, input.jobId === subject.jobId ? SELF_AUDIENCES : ['everyone']);
  return shared.status === 'shown' ? { minimum: shared.range.min, maximum: shared.range.max, currency: shared.range.currency } : null;
});

/** The For me and My team sections are for workers only: a former worker or a pre-hire is refused. */
function workersOnly(stage: string | null): void {
  if (stage === null || stage === 'worker') return;
  throw new HuvelaError('no_access', { i18nKey: 'huvela.access.errors.stage', params: { stage }, details: { rule: 'access.stage' }, message: 'compensation: workers only' });
}

async function jobTitles(ctx: OperationContext, on: LocalDate): Promise<Map<Id, string>> {
  return new Map((await listJobs(ctx, { on, includeInactive: true })).map(job => [job.id, job.title]));
}

export interface MyRangeRow {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly jobTitle: string | null;
  readonly range: RangeShown;
}

/**
 * Compensation's section of For me › My pay (the page is the `pay` area's): for each of my
 * relationships in force, my range when its structure shares ranges with the person (`own_range` or
 * `everyone`), or why not. Nobody else's data; workers only.
 */
export const myRange = defineQuery('compensation.myRange', async (ctx, input: { on?: LocalDate | null }): Promise<{ on: LocalDate; rows: MyRangeRow[] }> => {
  const access = await accessContext(ctx);
  workersOnly(access.stage);
  const on = input.on ?? access.today;
  if (access.relationshipIds.length === 0) return { on, rows: [] };
  const subjects = await subjectsOf(ctx, access.relationshipIds, on);
  const answers = await answerFor(ctx, [...subjects.values()], on);
  const titles = await jobTitles(ctx, on);
  return {
    on,
    rows: [...subjects.entries()].map(([id, subject]) => ({
      relationshipId: id,
      legalEntityId: subject.placement.legalEntityId as Id,
      jobTitle: subject.jobId ? titles.get(subject.jobId) ?? null : null,
      range: shown(answers.get(id) ?? NOT_CONFIGURED, SELF_AUDIENCES),
    })),
  };
});

export interface TeamPayRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly jobTitle: string | null;
  readonly range: RangeShown;
}

/**
 * My team › Pay: my direct reports today, with each one's range when its structure shares ranges
 * with managers (`managers_for_reports` or `everyone`). Pay itself is never shown here: a manager
 * reads pay only through a Grant covering `compensation` (ADR 0008), and until the `pay` area
 * answers `payFacts` every pay answer is `pay_unsupported`. Workers only.
 */
export const teamPay = defineQuery('compensation.teamPay', async (ctx, input: { on?: LocalDate | null }): Promise<{ on: LocalDate; manages: boolean; pay: 'supported' | 'unsupported'; rows: TeamPayRow[] }> => {
  const access = await accessContext(ctx);
  workersOnly(access.stage);
  const on = input.on ?? access.today;
  const pay = payFacts().status;
  const reportIds = new Set<Id>();
  for (const managerRelationshipId of access.relationshipIds) {
    for (const id of await people(ctx).reports(ctx, { managerRelationshipId, on, depth: 1 })) reportIds.add(id);
  }
  if (reportIds.size === 0) return { on, manages: false, pay, rows: [] };
  const subjects = await subjectsOf(ctx, [...reportIds], on);
  const answers = await answerFor(ctx, [...subjects.values()], on);
  const titles = await jobTitles(ctx, on);
  const personIds = [...new Set([...subjects.values()].flatMap(subject => (subject.personId ? [subject.personId] : [])))];
  const names = await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  const rows: TeamPayRow[] = [];
  for (const [id, subject] of subjects) {
    if (!subject.personId) continue;
    rows.push({
      relationshipId: id,
      personId: subject.personId,
      name: names.get(subject.personId) ?? '',
      jobTitle: subject.jobId ? titles.get(subject.jobId) ?? null : null,
      range: shown(answers.get(id) ?? NOT_CONFIGURED, MANAGER_AUDIENCES),
    });
  }
  return { on, manages: true, pay, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
});

/**
 * The range a proposed hire would get on a date, for the specialist's range preview and for
 * the recruiting offer (`recruiting.payRange`, which applies the `candidates` audience itself).
 */
export const previewRange = defineQuery('compensation.previewRange', async (ctx, input: ProposedHire & { date: LocalDate }): Promise<RangeAnswer> => {
  const { date, ...proposedHire } = input;
  return rangeFor(ctx, { subject: { proposedHire }, date });
});
