/**
 * Ports declared by operation group `cost` of the `compensation` area (Country Pack ports, ports
 * other areas implement, registries). Re-exported by the area's `ports.ts`, the file Country Packs
 * and other areas' composition files import.
 */
import { z } from 'zod';
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import type { Money } from '../../../kernel/quantities';
import type { Instant, LocalDate } from '../../../kernel/time';

export interface LoadingAssumption {
  readonly name: string;
  readonly currency: string;
  readonly rate: string;
  readonly fixedMonthly: string;
  readonly paymentsPerYear: number;
}

export interface EmployerCostPort {
  employerCost(input: {
    readonly base: Money;
    readonly on: LocalDate;
    readonly category: string | null;
    readonly assumption: LoadingAssumption | null;
    readonly establishment: Readonly<Record<string, string | boolean>>;
    readonly entity: Readonly<Record<string, string | boolean>>;
  }): readonly { component: string; amount: Money | null }[];
}

export const employerCostPort = definePort<EmployerCostPort>({ name: 'compensation.employerCost', statutory: false, labelKey: 'huvela.compensation.cost.employer_cost' });

export interface DatedEmployerCost {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly amount: string;
  readonly currency: string;
  readonly component: string;
  readonly pin: string;
}

export interface CostSources {
  payrollActuals?(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt: Instant | null }): Promise<readonly DatedEmployerCost[]>;
  leaveFacts?(ctx: OperationContext, input: { relationshipIds: readonly Id[]; on: LocalDate }): Promise<readonly DatedEmployerCost[]>;
  contractualExtras?(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt: Instant | null }): Promise<readonly DatedEmployerCost[]>;
  employerFacts?(ctx: OperationContext, input: { legalEntityId: Id; on: LocalDate; asKnownAt: Instant | null }): Promise<{
    entity: Readonly<Record<string, string | boolean>>;
    establishments: ReadonlyMap<Id, Readonly<Record<string, string | boolean>>>;
    pins: readonly string[];
  }>;
}

let sources: CostSources = {};
export const costSources = (): CostSources => sources;
export function registerCostSources(value: CostSources): () => void {
  const previous = sources;
  sources = value;
  return () => {
    if (sources === value) sources = previous;
  };
}

export const peopleBudgetApproved = defineEventType('compensation.peopleBudget.approved.v1', z.object({ budgetId: Id.schema, versionId: Id.schema }));
export const costSnapshotTaken = defineEventType('compensation.costSnapshot.taken.v1', z.object({ snapshotId: Id.schema, legalEntityId: Id.schema }));
