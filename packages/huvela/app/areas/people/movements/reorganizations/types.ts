/**
 * The response types of the `movements/reorganizations` routes, mirrored on the client (client code
 * never imports `server/`), and the pure helpers the plan screens share.
 */
import type { AccessDiff } from '../batches/types';

export const REORGANIZATION_STATES = ['draft', 'pending', 'applied', 'rejected', 'withdrawn', 'cancelled'] as const;
export type ReorganizationState = (typeof REORGANIZATION_STATES)[number];

export const STATE_COLORS = {
  draft: 'neutral',
  pending: 'info',
  applied: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  cancelled: 'neutral',
} as const satisfies Record<ReorganizationState, string>;

export type UnitChange = 'created' | 'renamed' | 'moved' | 'closed';

export type PlanOperation
  = | { readonly op: 'create'; readonly ref: string; readonly newId?: string | null; readonly name: string; readonly typeCode: string; readonly parentId?: string | null; readonly parentRef?: string }
    | { readonly op: 'rename'; readonly unitId: string; readonly name: string }
    | { readonly op: 'move'; readonly unitId: string; readonly parentId?: string | null; readonly parentRef?: string }
    | { readonly op: 'close'; readonly unitId: string };

export interface ChartUnit {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: string | null;
}

export interface ChartNode extends ChartUnit {
  readonly changes: readonly UnitChange[];
  readonly previousName: string | null;
  readonly previousParentId: string | null;
}

/** A unit of one side of the chart, as a node of a graph. */
export interface StructureNode {
  readonly id: string;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: string | null;
}

/** A parent-to-child link of one side of the chart. */
export interface StructureEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
}

/** One side of the chart as the server computed it from the plan. */
export interface PlanStructure {
  readonly nodes: readonly StructureNode[];
  readonly edges: readonly StructureEdge[];
}

export interface PersonRef {
  readonly relationshipId: string;
  readonly displayName: string;
}

export interface PlanIssue {
  readonly rule: string;
  readonly path: readonly (string | number)[];
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface ReorganizationSummary {
  readonly id: string;
  readonly name: string;
  readonly effectiveDate: string;
  readonly state: ReorganizationState;
  readonly operationCount: number;
  readonly moveCount: number;
  readonly unitIds: readonly string[];
  readonly returnedFor: string | null;
  readonly createdAt: string;
  readonly appliedAt: string | null;
  readonly version: number;
}

export interface ReorganizationView extends ReorganizationSummary {
  readonly note: string | null;
  readonly operations: readonly PlanOperation[];
  readonly moves: readonly (PersonRef & { readonly fromUnitId: string | null; readonly toUnitId: string | null; readonly changes: Readonly<Record<string, unknown>> })[];
  readonly appointments: readonly { readonly unitId: string; readonly relationshipId: string; readonly displayName: string }[];
  readonly batchId: string | null;
  readonly approvalCaseId: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly chart: { readonly before: readonly ChartUnit[]; readonly after: readonly ChartNode[]; readonly closed: readonly ChartUnit[] };
  readonly structures: { readonly before: PlanStructure; readonly after: PlanStructure };
  readonly issues: readonly PlanIssue[];
  readonly peopleLeft: readonly (PersonRef & { readonly unitId: string | null })[];
  readonly managerChanges: readonly (PersonRef & { readonly before: PersonRef | null; readonly after: PersonRef | null })[] | null;
  readonly accessDiff: AccessDiff | null;
  readonly reresolved: readonly string[];
  readonly conflicts: readonly { readonly planId: string; readonly name: string; readonly unitIds: readonly string[] }[];
  readonly approver: { readonly personId: string; readonly displayName: string } | null;
  readonly can: { readonly edit: boolean; readonly submit: boolean; readonly withdraw: boolean; readonly cancel: boolean };
}

export interface PlanPayload {
  readonly name: string;
  readonly effectiveDate: string;
  readonly operations: readonly PlanOperation[];
  readonly moves: readonly { readonly relationshipId: string; readonly changes: Readonly<Record<string, unknown>> }[];
  readonly appointments: readonly { readonly unitId: string; readonly relationshipId: string }[];
  readonly unitMoves: readonly { readonly fromUnitId: string; readonly toUnitId: string }[];
  readonly note: string | null;
}

/** A chart as rows in tree order, each with its depth, for an indented list. Pure. */
export function treeRows<U extends ChartUnit>(units: readonly U[]): { unit: U; depth: number }[] {
  const children = new Map<string | null, U[]>();
  for (const unit of units) {
    const parent = unit.parentId !== null && units.some(item => item.id === unit.parentId) ? unit.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), unit]);
  }
  const out: { unit: U; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number): void => {
    for (const unit of [...(children.get(parent) ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      out.push({ unit, depth });
      walk(unit.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
