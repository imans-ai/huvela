/**
 * Ports declared by operation group `workforce` of the `insights` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface PlanLine {
  id: Id;
  legalEntityId: Id;
  keyId: Id;
  month: LocalDate;
  plannedFte: string | null;
  jobId: Id | null;
  positionId: Id | null;
  kind: 'existing' | 'addition' | 'reduction';
}

interface PlanVersion { id: Id; axis: 'unit' | 'cost_centre'; state: string; year: number }

interface CommittedSlot {
  requisitionId: Id;
  legalEntityId: Id;
  unitId: Id;
  establishmentId: Id | null;
  costCentreId: Id | null;
  fte: string;
  kind: 'new' | 'replacement';
  replacesRelationshipId: Id | null;
}

interface WorkforceSources {
  plans(ctx: OperationContext): Promise<readonly PlanVersion[]>;
  lines(ctx: OperationContext, input: { versionId: Id }): Promise<readonly PlanLine[]>;
  slots(ctx: OperationContext, input: { on: LocalDate; legalEntityId?: Id }): Promise<readonly CommittedSlot[]>;
}

let sources: WorkforceSources = { plans: async () => [], lines: async () => [], slots: async () => [] };
export function registerWorkforceSources(port: WorkforceSources): void {
  sources = port;
}
export const workforceSources = () => sources;

interface FictionalBudget {
  year: number;
  name: string;
  axis: 'unit';
  lines: readonly (Omit<PlanLine, 'id' | 'positionId' | 'jobId'> & { currency: string; amount: null; jobId?: Id })[];
}
type DemoBudget = (ctx: OperationContext, input: FictionalBudget) => Promise<{ caseId: Id; versionId: Id }>;
let demoBudget: DemoBudget | null = null;
export function registerWorkforceDemoBudget(port: DemoBudget): void {
  demoBudget = port;
}
export const workforceDemoBudget = () => demoBudget;
