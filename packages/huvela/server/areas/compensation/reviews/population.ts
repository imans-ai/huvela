/**
 * The candidates of a review and their pay reading: the relationships in force in the review's
 * Legal Entities, read through the people port's predicate facts, evaluated against the eligibility
 * and placed in the planning hierarchy; and the baseline pay, the Range Position and the
 * protected-leave boolean frozen at launch. Internal to the group: the callers decide access for
 * their own subject.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { UNKNOWN, people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { positionInRange } from '../structures';
import { type CandidateFacts, type EligibilityAnswer, evaluateEligibility, prorationOf } from './domain/eligibility';
import { type BudgetUnitNode, type Placement, placeParticipant } from './domain/hierarchy';
import { leaveFacts } from './ports';
import type { Baseline } from './schema';
import type { BudgetUnitRow, ReviewRow } from './store';

export interface Candidate extends CandidateFacts {
  readonly personId: Id;
  readonly jobId: Id | null;
  readonly unitId: Id | null;
  readonly answer: EligibilityAnswer;
  readonly placement: Placement | null;
  readonly proration: string;
}

const known = <T>(value: T | typeof UNKNOWN): T | null => (value === UNKNOWN ? null : value);

export const nodesOf = (units: readonly BudgetUnitRow[]): BudgetUnitNode[] =>
  units.map(unit => ({ id: unit.id, parentId: unit.parentId, unitId: unit.unitId, plannerPersonId: unit.plannerPersonId }));

/** Every relationship in force today in the review's Legal Entities, with its eligibility and placement. */
export async function candidatesOf(ctx: OperationContext, review: ReviewRow, units: readonly BudgetUnitRow[], on: LocalDate): Promise<Candidate[]> {
  if (review.legalEntityIds.length === 0) return [];
  const facts = await people(ctx).relationshipFacts(ctx, { on, predicates: [{ kind: 'legal_entity', values: [...review.legalEntityIds] }] });
  const nodes = nodesOf(units);
  return facts.map((fact) => {
    const unitLine = known(fact.unitLine) ?? [];
    const candidate: CandidateFacts = {
      relationshipId: fact.relationshipId,
      legalEntityId: fact.legalEntityId,
      kind: fact.kind,
      start: fact.start,
      end: fact.end,
      serviceFrom: fact.serviceFrom,
      establishmentId: known(fact.establishmentId),
      unitLine,
    };
    const answer = evaluateEligibility(review.eligibility, candidate, { scope: review.legalEntityIds, effectiveDate: review.effectiveDate });
    return {
      ...candidate,
      personId: fact.personId,
      jobId: known(fact.jobId),
      unitId: known(fact.unitId),
      answer,
      placement: answer.eligible ? placeParticipant(nodes, { personId: fact.personId, unitLine }) : null,
      proration: prorationOf(candidate, { from: review.periodFrom, to: review.periodTo }),
    };
  });
}

/** The pay reading of each relationship today, as frozen at launch and compared with later ("basis changed"). */
export async function baselinesOf(ctx: OperationContext, candidates: readonly Pick<Candidate, 'relationshipId' | 'jobId' | 'unitId'>[], on: LocalDate): Promise<Map<Id, Baseline>> {
  const out = new Map<Id, Baseline>();
  if (candidates.length === 0) return out;
  const positions = await positionInRange(ctx, { relationshipIds: candidates.map(item => item.relationshipId), date: on });
  const byId = new Map(positions.map(answer => [answer.relationshipId, answer]));
  for (const candidate of candidates) {
    const answer = byId.get(candidate.relationshipId);
    const range = answer?.range.status === 'found' ? answer.range : null;
    const pay = answer?.pay;
    if (pay?.status === 'measured') {
      out.set(candidate.relationshipId, {
        amount: pay.contractual.amount,
        currency: pay.contractual.currency,
        payUnit: pay.contractual.basis,
        referencePay: pay.referencePay,
        rangePosition: pay.rangePosition,
        gradeCode: range?.grade.code ?? null,
        jobId: candidate.jobId,
        unitId: candidate.unitId,
        unavailable: null,
      });
    }
    else {
      out.set(candidate.relationshipId, {
        amount: null,
        currency: null,
        payUnit: null,
        referencePay: null,
        rangePosition: null,
        gradeCode: range?.grade.code ?? null,
        jobId: candidate.jobId,
        unitId: candidate.unitId,
        unavailable: pay?.status ?? 'pay_missing',
      });
    }
  }
  return out;
}

/** Whether each relationship was on protected leave during the review period; empty while `leaveFacts` is unsupported. */
export async function protectedLeaveOf(ctx: OperationContext, review: Pick<ReviewRow, 'periodFrom' | 'periodTo'>, relationshipIds: readonly Id[]): Promise<ReadonlyMap<Id, boolean>> {
  const port = leaveFacts();
  if (port.status === 'unsupported' || relationshipIds.length === 0) return new Map();
  return port.port.protectedLeaveDuring(ctx, { relationshipIds, period: { from: review.periodFrom, to: review.periodTo } });
}

/** Whether the pay in force differs from the baseline. */
export function basisChanged(baseline: Baseline, now: Baseline | undefined): boolean {
  if (!now) return false;
  return baseline.amount !== now.amount || baseline.payUnit !== now.payUnit || baseline.jobId !== now.jobId;
}
