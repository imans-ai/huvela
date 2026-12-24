/**
 * The worklists of pay against the ranges: the people whose
 * Reference Pay is below their range minimum (`belowMinimum`, where a Collective Adjustment or a
 * new range leaves someone) and the people outside their range either way (`outsideRange`).
 * Computed on read on a date and never stored: the relationships in force in the Legal Entities
 * some structure covers, measured with `positionInRange`.
 *
 * Read under `huvela.compensation.view` through the access kernel: a relationship outside the
 * viewer's population is not listed, and neither is one whose rule does not carry `compensation`
 * (a worklist about pay shows nobody whose pay it cannot show). Until the `pay` area answers
 * `payFacts`, the lists are empty and say `pay: 'unsupported'`.
 */
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { listJobs } from '../../org';
import { relationshipsIn } from '../../people';
import { gapToMinimum } from './domain/measure';
import { compensationToday } from './kinds';
import { payFacts } from './ports';
import { positionInRange } from './ranges';
import { reachedPay } from './reach';
import type { PayBasis } from './schema';
import { allStructures } from './structures';
import { subjectsOf } from './subjects';

export type WorklistKind = 'below_minimum' | 'outside_range';

export interface WorklistRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly legalEntityId: Id;
  readonly jobTitle: string | null;
  readonly structureCode: string;
  readonly grade: { readonly code: string; readonly name: string };
  readonly currency: string;
  readonly basis: PayBasis;
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  /** Reference Pay at full-time equivalent in the structure's basis. */
  readonly referencePay: string;
  readonly compaRatio: string | null;
  readonly rangePosition: string | null;
  readonly side: 'below' | 'above';
  /** What it takes to reach the minimum, in the structure's basis (zero above the range). */
  readonly gapToMinimum: string;
  readonly stepCode: string | null;
}

export interface Worklist {
  readonly kind: WorklistKind;
  readonly on: LocalDate;
  readonly pay: 'supported' | 'unsupported';
  readonly rows: readonly WorklistRow[];
}

async function worklist(ctx: OperationContext, kind: WorklistKind, on: LocalDate): Promise<Worklist> {
  if (payFacts().status === 'unsupported') return { kind, on, pay: 'unsupported', rows: [] };
  const structures = (await allStructures(ctx)).filter(row => row.retiredOn === null || on < row.retiredOn);
  const legalEntityIds = [...new Set(structures.flatMap(row => row.scope.legalEntityIds))] as Id[];
  const listed = await relationshipsIn(ctx, { legalEntityIds, on, reader: { capability: 'huvela.compensation.view' } });
  if (listed.length === 0) return { kind, on, pay: 'supported', rows: [] };
  const positions = await positionInRange(ctx, { relationshipIds: listed.map(row => row.id), date: on });
  const outside = positions.filter((answer) => {
    if (answer.pay.status !== 'measured') return false;
    return kind === 'below_minimum' ? answer.pay.belowMinimum : answer.pay.belowMinimum || answer.pay.aboveMaximum;
  });
  const byId = new Map(listed.map(row => [row.id, row]));
  const reached = await reachedPay(ctx, {
    capability: 'huvela.compensation.view',
    subjects: outside.flatMap((answer) => {
      const row = byId.get(answer.relationshipId);
      return row ? [{ relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId }] : [];
    }),
    describe: { worklist: kind },
  });
  const shown = outside.filter(answer => reached.get(answer.relationshipId)?.pay === true);
  if (shown.length === 0) return { kind, on, pay: 'supported', rows: [] };
  const subjects = await subjectsOf(ctx, shown.map(answer => answer.relationshipId), on);
  const titles = new Map((await listJobs(ctx, { on, includeInactive: true })).map(job => [job.id, job.title]));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(shown.map(answer => byId.get(answer.relationshipId)!.personId))], purpose: 'everyday' });
  const rows: WorklistRow[] = [];
  for (const answer of shown) {
    const relationship = byId.get(answer.relationshipId)!;
    if (answer.range.status !== 'found' || answer.pay.status !== 'measured') continue;
    const jobId = subjects.get(answer.relationshipId)?.jobId ?? null;
    const range = answer.range;
    rows.push({
      relationshipId: relationship.id,
      personId: relationship.personId,
      name: names.get(relationship.personId) ?? '',
      legalEntityId: relationship.legalEntityId,
      jobTitle: jobId ? titles.get(jobId) ?? null : null,
      structureCode: range.structureCode,
      grade: { code: range.grade.code, name: range.grade.name },
      currency: range.currency,
      basis: range.basis,
      min: range.min,
      midpoint: range.midpoint,
      max: range.max,
      referencePay: answer.pay.referencePay,
      compaRatio: answer.pay.compaRatio,
      rangePosition: answer.pay.rangePosition,
      side: answer.pay.belowMinimum ? 'below' : 'above',
      gapToMinimum: gapToMinimum(answer.pay.referencePay, { gradeId: range.grade.id, min: range.min, midpoint: range.midpoint, max: range.max, steps: range.steps }),
      stepCode: answer.pay.stepCode,
    });
  }
  return { kind, on, pay: 'supported', rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** People whose Reference Pay is below their range minimum on a date (today by default). */
export const belowMinimum = defineQuery('compensation.belowMinimum', async (ctx, input: { on?: LocalDate | null }): Promise<Worklist> =>
  worklist(ctx, 'below_minimum', input.on ?? compensationToday(ctx)));

/** People whose Reference Pay is below their range minimum or above its maximum on a date (today by default). */
export const outsideRange = defineQuery('compensation.outsideRange', async (ctx, input: { on?: LocalDate | null }): Promise<Worklist> =>
  worklist(ctx, 'outside_range', input.on ?? compensationToday(ctx)));
