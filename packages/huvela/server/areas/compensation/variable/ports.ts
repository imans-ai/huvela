/**
 * Ports declared by operation group `variable` of the `compensation` area (Country Pack ports,
 * ports other areas implement, registries). Re-exported by the area's `ports.ts`, the file Country
 * Packs and other areas' composition files import.
 */
import { z } from 'zod';
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';

export const PLAN_KINDS = ['bonus', 'profit_sharing', 'commission', 'spot_award', 'lump_sum', 'retention'] as const;
export const NATURES = ['salary', 'non_salary_award', 'profit_sharing', 'unclassified'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export type Nature = (typeof NATURES)[number];

export interface Instrument {
  readonly kind: 'joint_committee' | 'collective_agreement';
  readonly parties: readonly string[];
  readonly signedOn: LocalDate;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly rulesDocument: Id;
  readonly filingEvidence: Id;
  readonly unionRepresentative?: string;
  readonly unionNotice?: { readonly document: Id; readonly deadline: LocalDate };
  readonly clauseVersion?: Id;
}

export interface Classification {
  readonly nature: Nature;
  readonly ordinaryBar?: string;
  readonly superiorResult?: string;
  readonly liberality?: string;
  readonly evidence?: Id;
}

export interface PlanReview {
  readonly kind: PlanKind;
  readonly classification: Classification;
  readonly instrument: Instrument | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly payments: readonly LocalDate[];
  readonly categories: readonly string[];
  readonly excludeLeavers: boolean;
}

export interface VariableReview {
  readonly status: 'reviewed' | 'unsupported';
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface VariablePackPort {
  readonly natures: readonly Nature[];
  defaultNature(kind: PlanKind): Nature;
  reviewPlanVersion(input: PlanReview): VariableReview;
  reviewAwardRun(input: { nature: Nature; payment: LocalDate; otherPayments: readonly LocalDate[] }): VariableReview;
}

export const variablePackPort = definePort<VariablePackPort>({ name: 'compensation.variable', statutory: false, labelKey: 'huvela.compensation.variable.title' });

export interface AwardInstruction {
  readonly key: string;
  readonly relationshipId: Id;
  readonly payElementClass: string;
  readonly nature: Nature;
  readonly amount: string;
  readonly currency: string;
  readonly earningPeriod: { readonly from: LocalDate; readonly to: LocalDate };
  readonly intendedPaymentDate: LocalDate;
  readonly sourceRef: Id;
}

export const SETTLEMENTS = ['unknown', 'unpaid', 'paid', 'reversed'] as const;
export type Settlement = (typeof SETTLEMENTS)[number];
export type PayInputResult = { readonly status: 'accepted' } | { readonly status: 'rejected'; readonly reason: string };
export interface PayInputPort {
  classes(ctx: OperationContext, input: { legalEntityId: Id; date: LocalDate }): Promise<readonly string[]>;
  submit(ctx: OperationContext, items: readonly AwardInstruction[]): Promise<ReadonlyMap<string, PayInputResult>>;
  withdraw(ctx: OperationContext, key: string): Promise<PayInputResult>;
  status(ctx: OperationContext, keys: readonly string[]): Promise<ReadonlyMap<string, Settlement>>;
}

let payroll: PayInputPort | undefined;
export function registerPayInputs(adapter: PayInputPort): () => void {
  payroll = adapter;
  return () => {
    if (payroll === adapter) payroll = undefined;
  };
}

export const payInputs = () => payroll ? { status: 'supported' as const, port: payroll } : { status: 'unsupported' as const };

export const variablePlanPublished = defineEventType('compensation.variablePlanVersion.published.v1', z.object({ versionId: Id.schema }));
export const awardRunApproved = defineEventType('compensation.awardRun.approved.v1', z.object({ runId: Id.schema }));
export const awardDeliveryChanged = defineEventType('compensation.award.deliveryChanged.v1', z.object({ awardId: Id.schema }));
