/**
 * Ports declared by operation group `requisitions` of the `recruiting` area. Re-exported by the
 * area's `ports.ts`.
 *
 * - `recruiting.payRange`: the pay range that applies to the requisition's Job at its Legal Entity
 *   and Establishment on a date, answered by compensation's `rangeFor` (wired from the composition
 *   root). It is stored as a snapshot on each submitted revision and shown beside the requisition's
 *   own budget. Absent, or answering nothing: no snapshot, and the requisition keeps only its own
 *   budget.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { RelationshipKind } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import type { PayPeriod } from './domain/terms';

export type PlanCapacityStatus = 'within' | 'exceeds' | 'no_plan' | 'unavailable';
export interface PlanCapacityPort {
  capacity(ctx: OperationContext, input: { legalEntityId: Id; unitId: Id; jobId: Id; costCentreId: Id | null; requisitionId?: Id; fte: string; on: LocalDate }): Promise<PlanCapacityStatus>;
}

let planCapacity: PlanCapacityPort | null = null;
export function registerPlanCapacity(port: PlanCapacityPort): () => void {
  planCapacity = port;
  return () => {
    if (planCapacity === port) planCapacity = null;
  };
}

export const planCapacityFor = async (ctx: OperationContext, input: Parameters<PlanCapacityPort['capacity']>[1]): Promise<PlanCapacityStatus> => planCapacity ? planCapacity.capacity(ctx, input) : 'unavailable';

export interface RecruitingQuotaHint {
  readonly quotas: readonly { readonly code: string; readonly labelKey: string; readonly base: number; readonly required: number; readonly filled: number | null }[];
}
type QuotaPort = (ctx: OperationContext, input: { legalEntityId: Id; date: LocalDate }) => Promise<RecruitingQuotaHint | null>;
let quotaStatus: QuotaPort | null = null;
export function registerQuotaStatus(port: QuotaPort): () => void {
  quotaStatus = port;
  return () => {
    if (quotaStatus === port) quotaStatus = null;
  };
}
export const quotaStatusFor: QuotaPort = async (ctx, input) => quotaStatus ? quotaStatus(ctx, input) : null;

/** What a requisition asks the range for. */
export interface PayRangeQuestion {
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly jobId: Id;
  readonly relationshipKind: RelationshipKind;
  readonly on: LocalDate;
}

/** A range as it stood when the requisition was submitted. */
export interface PayRangeSnapshot {
  /** The structure and grade the range comes from, as its owner names them. */
  readonly reference: string;
  /** The version of the structure that was in force. */
  readonly version: string;
  readonly min: string;
  readonly max: string;
  readonly currency: string;
  readonly payPeriod: PayPeriod;
}

export interface PayRangePort {
  rangeFor(ctx: OperationContext, question: PayRangeQuestion): Promise<PayRangeSnapshot | null>;
}

let payRange: PayRangePort | null = null;

/** Registers the pay range source; called once from the composition root. Returns the unregistration, for tests. */
export function registerPayRange(port: PayRangePort): () => void {
  payRange = port;
  return () => {
    if (payRange === port) payRange = null;
  };
}

/** The range for a requisition, or `null` when nobody answers or no range applies. */
export async function payRangeFor(ctx: OperationContext, question: PayRangeQuestion): Promise<PayRangeSnapshot | null> {
  return payRange ? payRange.rangeFor(ctx, question) : null;
}
