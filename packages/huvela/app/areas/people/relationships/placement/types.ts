/**
 * The shapes the `relationships/placement` client group reads and sends, mirroring the group's
 * routes (`/api/huvela/ui/people/persons/[personId]/placement`, `/relationships/managers`), the ids
 * of its contributions, and small pure helpers. Never imports `server/`.
 */

export const WORK_ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;
export type WorkArrangement = (typeof WORK_ARRANGEMENTS)[number];

export const REPORTING_MODES = ['unit_head', 'explicit'] as const;
export type ReportingMode = (typeof REPORTING_MODES)[number];

/** The Movement-form steps of the four groups: `<group>.<fact group code>`. */
export const WORK_SETTING_STEP = 'relationships-placement.work_setting';
export const ASSIGNMENT_STEP = 'relationships-placement.assignment';
export const COST_ALLOCATION_STEP = 'relationships-placement.cost_allocation';
export const REPORTING_LINE_STEP = 'relationships-placement.reporting_line';

export const PLACEMENT_SECTION = 'relationships-placement.placement';

export const UNIT_FILTER = 'relationships-placement.unit';
export const JOB_FILTER = 'relationships-placement.job';
export const ESTABLISHMENT_FILTER = 'relationships-placement.establishment';
export const COST_CENTRE_FILTER = 'relationships-placement.cost_centre';
export const UNIT_COLUMN = 'relationships-placement.unit';
export const JOB_COLUMN = 'relationships-placement.job';
export const ESTABLISHMENT_COLUMN = 'relationships-placement.establishment';
export const MANAGER_COLUMN = 'relationships-placement.manager';

/** A reference as the server labels it; `label` is `null` when the record is gone. */
export interface PlacementRef {
  readonly id: string;
  readonly label: string | null;
  readonly code: string | null;
}

export interface WorkSettingValue {
  readonly establishment: PlacementRef;
  readonly workLocation: PlacementRef | null;
  readonly arrangement: WorkArrangement;
}

export interface AssignmentValue {
  readonly unit: PlacementRef;
  readonly job: PlacementRef;
  /** Absent when the viewer does not read employment facts. */
  readonly function?: PlacementRef | null;
}

export interface CostAllocationValue {
  readonly shares: readonly { readonly costCentre: PlacementRef; readonly share: string }[];
}

export interface ReportingLineValue {
  readonly mode: ReportingMode;
  readonly manager: PlacementRef | null;
  readonly dottedLines: readonly PlacementRef[];
}

export interface PlacementEntry<V> {
  readonly rowId: string;
  readonly from: string;
  /** First day it no longer holds. */
  readonly to: string | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly movementId: string | null;
  readonly recordedAt: string;
  readonly value: V;
}

export interface PlacementGroupView<V> {
  readonly current: PlacementEntry<V> | null;
  readonly upcoming: readonly PlacementEntry<V>[];
  readonly past: readonly PlacementEntry<V>[];
}

export interface PlacementRelationship {
  readonly id: string;
  /** Each absent when the viewer may not read the group. */
  readonly workSetting?: PlacementGroupView<WorkSettingValue>;
  readonly assignment?: PlacementGroupView<AssignmentValue>;
  readonly costAllocation?: PlacementGroupView<CostAllocationValue>;
  readonly reportingLine?: PlacementGroupView<ReportingLineValue>;
  /** For a draft: what the hire proposes; a group is absent when not readable, `null` when not proposed. */
  readonly draft: {
    readonly workSetting?: WorkSettingValue | null;
    readonly assignment?: AssignmentValue | null;
    readonly costAllocation?: CostAllocationValue | null;
    readonly reportingLine?: ReportingLineValue | null;
  } | null;
}

export interface Placement {
  readonly personId: string;
  readonly on: string;
  readonly relationships: readonly PlacementRelationship[];
}

export interface ManagerCandidate {
  readonly relationshipId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly legalEntity: string;
  readonly job: string | null;
}

/** One relationship of a people-list row, as the placement columns show it. */
export interface PlacementCell {
  readonly relationshipId: string;
  readonly unit?: PlacementRef | null;
  readonly job?: PlacementRef | null;
  readonly establishment?: PlacementRef | null;
  readonly manager?: { readonly mode: ReportingMode; readonly manager: PlacementRef | null } | null;
}

/** The cells a placement column received (an array), or none. */
export function placementCellsOf(value: unknown): PlacementCell[] {
  return Array.isArray(value) ? value as PlacementCell[] : [];
}

/** A reference's label, else its code, else `fallback`. */
export function refLabel(ref: PlacementRef | null | undefined, fallback: string): string {
  return ref?.label ?? ref?.code ?? fallback;
}

/** What the work-setting step sends. */
export interface WorkSettingProposal {
  establishmentId: string | null;
  workLocationId: string | null;
  arrangement: WorkArrangement;
}

/** What the assignment step sends. */
export interface AssignmentProposal {
  unitId: string | null;
  jobId: string | null;
  functionJobId: string | null;
  /** The Position held, while position management is on; its unit and Job are then the Assignment's. */
  positionId?: string | null;
}

/** What the Cost Allocation step sends: shares, or none for the unit's default. */
export interface CostAllocationProposal {
  shares?: { costCentreId: string; share: string }[];
}

/** What the Reporting Line step sends; no mode means the Organization's default. */
export interface ReportingLineProposal {
  mode?: ReportingMode;
  managerRelationshipId: string | null;
  dottedLineIds: string[];
}

/** A share as a percentage for display (`0.6` → 60%). */
export function sharePercent(share: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(Number(share));
}
