/** The composables of the Collective Adjustment screens. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AdjustmentDetail, AdjustmentSummary, LapsedClause, LapsedDecision, ReadjustmentClause } from './types';

const BASE = '/api/huvela/ui/pay/adjustments';

/** The Collective Adjustments, newest first. */
export function useCollectiveAdjustments(): HuvelaQuery<readonly AdjustmentSummary[]> {
  return useHuvelaQuery<readonly AdjustmentSummary[]>(BASE, { isEmpty: rows => rows.length === 0 });
}

/** One adjustment with the rows the viewer reaches. */
export function useCollectiveAdjustment(id: MaybeRefOrGetter<string>): HuvelaQuery<AdjustmentDetail> {
  return useHuvelaQuery<AdjustmentDetail>(() => `${BASE}/${toValue(id)}`);
}

/** The readjustment clauses an adjustment can be planned from. */
export function useReadjustmentClauses(): HuvelaQuery<readonly ReadjustmentClause[]> {
  return useHuvelaQuery<readonly ReadjustmentClause[]>(`${BASE}/clauses`, { isEmpty: rows => rows.length === 0 });
}

/** The lapsed clause reviews with their decisions. */
export function useLapsedClauses(): HuvelaQuery<readonly LapsedClause[]> {
  return useHuvelaQuery<readonly LapsedClause[]>(`${BASE}/lapsed`, { isEmpty: rows => rows.length === 0 });
}

interface PlanInput {
  readonly agreementId: string;
  readonly clauseVersionId: string;
  readonly legalEntityId: string;
}

interface ReviseInput {
  readonly relationshipId: string;
  readonly state: 'resolved' | 'excluded';
  readonly proposedAmount: string | null;
  readonly note: string;
}

interface LapsedInput {
  readonly clauseId: string;
  readonly legalEntityId: string;
  readonly decision: LapsedDecision;
  readonly from: string | null;
  readonly reviewOn: string | null;
  readonly note: string | null;
}

export function usePlanAdjustment(): HuvelaCommand<PlanInput, AdjustmentDetail> {
  return useHuvelaCommand<PlanInput, AdjustmentDetail>('POST', BASE);
}

export function useReviseRow(id: MaybeRefOrGetter<string>): HuvelaCommand<ReviseInput, AdjustmentDetail> {
  return useHuvelaCommand<ReviseInput, AdjustmentDetail>('POST', () => `${BASE}/${toValue(id)}/rows`);
}

/** Preview or submit: the adjustment's next step, with its version. */
export function useAdjustmentStep(id: MaybeRefOrGetter<string>, step: 'preview' | 'submit'): HuvelaCommand<Record<string, never>, AdjustmentDetail> {
  return useHuvelaCommand<Record<string, never>, AdjustmentDetail>('POST', () => `${BASE}/${toValue(id)}/${step}`);
}

export function useWithdrawAdjustment(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, AdjustmentDetail> {
  return useHuvelaCommand<{ reason: string }, AdjustmentDetail>('POST', () => `${BASE}/${toValue(id)}/withdraw`);
}

export function useDecideLapsedClause(scope: () => 'pay' | 'benefits' | undefined): HuvelaCommand<LapsedInput, LapsedClause> {
  return useHuvelaCommand<LapsedInput, LapsedClause>('POST', () => scope() === 'benefits' ? '/api/huvela/ui/benefits/lapse-reviews' : `${BASE}/lapsed`);
}
