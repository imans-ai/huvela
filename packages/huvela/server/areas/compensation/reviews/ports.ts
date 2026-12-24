/**
 * Ports declared by operation group `reviews` of the `compensation` area. Re-exported by the area's
 * `ports.ts`, the file other areas' composition files import. The consumer declares each port;
 * with no implementation registered it answers `unsupported`, and the review works without it
 * ("no signal" is its own category). Huvela registers none for `leaveFacts`.
 *
 * - `performanceSignal` (the `performance` area's `PerformanceResults`): the released result of
 *   each relationship as of a date, with `contested` when a contest is open; the review registers a
 *   Result Use for every result it guides a proposal with (`recordUse`) and never reads a rating
 *   before release.
 * - `goalResults`: per relationship, `{ ref, attainment | null, final }` for a period; a null stays
 *   null.
 * - `leaveFacts`: whether a relationship was on protected leave during a period, a boolean and
 *   never the reason.
 *
 * Events (references only): `compensation.review.launched.v1`, `compensation.review.closed.v1` and
 * `compensation.decisionPackage.approved.v1`.
 */
import { z } from 'zod';
import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';

/** What a port answers: its implementation, or `unsupported` while none is registered. */
export type PortAnswer<P> = { readonly status: 'supported'; readonly port: P } | { readonly status: 'unsupported' };

function slot<P>() {
  let handler: P | null = null;
  return {
    register(port: P): () => void {
      const previous = handler;
      handler = port;
      return () => {
        if (handler === port) handler = previous;
      };
    },
    answer(): PortAnswer<P> {
      return handler ? { status: 'supported', port: handler } : { status: 'unsupported' };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// performanceSignal

export interface PerformanceSignal {
  /** The released band: its code (a row of the Guideline Matrix), its rank and its label. */
  readonly band: { readonly code: string; readonly rank: number; readonly label: string };
  readonly scaleVersion: string;
  /** The result version the band comes from, for the Result Use. */
  readonly resultVersionId: Id;
  readonly releasedAt: string;
  /** A contest of the result is open: the row is flagged and the decision records it. */
  readonly contested: boolean;
}

export interface PerformanceSignalPort {
  /** The released result of each relationship as of `asOf`, or `null` when none is released. */
  releasedResults(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly asOf: LocalDate }): Promise<ReadonlyMap<Id, PerformanceSignal | null>>;
  /** Records that a review used a released result to guide a proposal. */
  recordUse(ctx: OperationContext, input: { readonly resultVersionId: Id; readonly purpose: 'pay_review'; readonly reference: { readonly kind: string; readonly id: Id } }): Promise<void>;
}

const performance = slot<PerformanceSignalPort>();

/** Registers performance's adapter, from `server/composition/`; returns the unregistration, for tests. */
export const registerPerformanceSignal = (port: PerformanceSignalPort): (() => void) => performance.register(port);
export const performanceSignal = (): PortAnswer<PerformanceSignalPort> => performance.answer();

// ---------------------------------------------------------------------------------------------
// goalResults

export interface GoalResult {
  readonly ref: string;
  /** `null` stays `null`: unmeasured is shown as unmeasured. */
  readonly attainment: number | null;
  /** Only sealed Goal Results are final. */
  readonly final: boolean;
}

export interface GoalResultsPort {
  goalResults(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly period: { readonly from: LocalDate; readonly to: LocalDate } }): Promise<ReadonlyMap<Id, readonly GoalResult[]>>;
}

const goals = slot<GoalResultsPort>();

export const registerGoalResults = (port: GoalResultsPort): (() => void) => goals.register(port);
export const goalResults = (): PortAnswer<GoalResultsPort> => goals.answer();

// ---------------------------------------------------------------------------------------------
// leaveFacts

export interface LeaveFactsPort {
  /** Whether each relationship was on protected leave during the period: a boolean, never the reason. */
  protectedLeaveDuring(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly period: { readonly from: LocalDate; readonly to: LocalDate } }): Promise<ReadonlyMap<Id, boolean>>;
}

const leave = slot<LeaveFactsPort>();

export const registerLeaveFacts = (port: LeaveFactsPort): (() => void) => leave.register(port);
export const leaveFacts = (): PortAnswer<LeaveFactsPort> => leave.answer();

type ReleaseCutOff = (ctx: OperationContext, payScheduleId: Id, effectiveDate: LocalDate) => Promise<LocalDate | null>;
const cutOff = slot<ReleaseCutOff>();
export const registerReviewReleaseCutOff = (read: ReleaseCutOff): (() => void) => cutOff.register(read);
export const reviewReleaseCutOff = (): PortAnswer<ReleaseCutOff> => cutOff.answer();

// ---------------------------------------------------------------------------------------------
// Events (references only)

/** A review was launched: its population is frozen and its planners hold their Grants. */
export const reviewLaunched = defineEventType('compensation.review.launched.v1', z.object({ reviewId: Id.schema }));

/** A review was closed or cancelled; its planners' Grants have ended. */
export const reviewClosed = defineEventType('compensation.review.closed.v1', z.object({ reviewId: Id.schema, outcome: z.enum(['closed', 'cancelled']) }));

/** A Decision Package was approved: its rows are Authorized Movements waiting for their release. */
export const decisionPackageApproved = defineEventType('compensation.decisionPackage.approved.v1', z.object({ reviewId: Id.schema, packageId: Id.schema, legalEntityId: Id.schema }));
