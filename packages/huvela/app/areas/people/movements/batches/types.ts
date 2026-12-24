/**
 * The response types of the `movements/batches` routes, mirrored on the client (client code never
 * imports `server/`), and the pure helpers the batch screens share.
 */

export const BATCH_MOVEMENT_TYPES = ['job_change', 'transfer', 'reporting_change', 'contract_change', 'pay_change'] as const;
export type BatchMovementType = (typeof BATCH_MOVEMENT_TYPES)[number];

export const BATCH_STATES = ['draft', 'pending', 'applied', 'rejected', 'withdrawn', 'split'] as const;
export type BatchState = (typeof BATCH_STATES)[number];

export type BatchSource = 'filter' | 'sheet' | 'reorganization';

/** The fact groups each type may change, for the common-values steps the form shows. */
export const GROUPS_OF_TYPE: Readonly<Record<BatchMovementType, readonly string[]>> = {
  job_change: ['assignment', 'contract_terms', 'work_setting', 'cost_allocation', 'reporting_line', 'base_pay'],
  transfer: ['work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'worktime.arrangement'],
  reporting_change: ['reporting_line'],
  contract_change: ['contract_terms', 'work_setting', 'base_pay', 'worktime.arrangement'],
  pay_change: ['base_pay'],
};

export const STATE_COLORS = {
  draft: 'neutral',
  pending: 'info',
  applied: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  split: 'warning',
} as const satisfies Record<BatchState, string>;

/** The fact-group code a Movement-form step edits: the part of its id after the group's name. */
export const groupOfStep = (stepId: string): string => stepId.slice(stepId.indexOf('.') + 1);

export interface BatchFilter {
  readonly worklist?: string | null;
  readonly filters?: Readonly<Record<string, string>> | null;
  readonly personIds?: readonly string[] | null;
  readonly relationshipIds?: readonly string[] | null;
}

export interface Finding {
  readonly severity: 'error' | 'warning';
  readonly group: string;
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface BatchGroupChange {
  readonly code: string;
  readonly labelKey: string;
  readonly entries: readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[];
}

export interface BatchRowView {
  readonly movementId: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly movementState: string;
  readonly stale: boolean;
  readonly groups: readonly BatchGroupChange[];
  readonly findings: readonly Finding[];
  readonly recordsOnly: boolean;
}

export interface BatchSummary {
  readonly id: string;
  readonly type: BatchMovementType;
  readonly reasonCode: string | null;
  readonly effectiveDate: string;
  readonly state: BatchState;
  readonly source: BatchSource;
  readonly size: number;
  readonly legalEntityIds: readonly string[];
  readonly staleCount: number;
  readonly reorganizationId: string | null;
  readonly splitFromId: string | null;
  readonly createdAt: string;
  readonly appliedAt: string | null;
  readonly version: number;
}

export interface GrantChange {
  readonly grantId: string;
  readonly userName: string | null;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly gained: readonly string[];
  readonly lost: readonly string[];
}

export interface ClosingUnitGrant {
  readonly grantId: string;
  readonly userName: string | null;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly closingUnitIds: readonly string[];
  readonly proposedUnitId: string | null;
}

export interface AccessDiff {
  readonly changes: readonly GrantChange[];
  readonly closingUnitGrants: readonly ClosingUnitGrant[];
}

export interface BatchView extends BatchSummary {
  readonly filter: BatchFilter | null;
  readonly common: Readonly<Record<string, unknown>>;
  readonly approvalCaseId: string | null;
  readonly importRunId: string | null;
  readonly splitInto: readonly string[];
  readonly rows: readonly BatchRowView[];
  readonly hiddenRows: number;
  readonly counts: { readonly errors: number; readonly warnings: number; readonly stale: number };
  readonly retroactive: boolean;
  readonly accessDiff: AccessDiff | null;
  readonly unitNames: Readonly<Record<string, string>>;
  readonly approvers: readonly { readonly key: string; readonly label: string | null }[];
  readonly can: { readonly submit: boolean; readonly withdraw: boolean; readonly editRows: boolean };
}

export interface ProposeResult {
  readonly batch: BatchView;
  readonly excluded: readonly string[];
}

export type SubmitResult
  = | { readonly status: 'submitted'; readonly batch: BatchSummary }
    | { readonly status: 'split'; readonly batches: readonly BatchSummary[] };

export interface ProposePayload {
  readonly type: BatchMovementType;
  readonly effectiveDate: string;
  readonly reasonCode: string | null;
  readonly filter: BatchFilter;
  readonly common: Readonly<Record<string, unknown>>;
}

/** A value of a preview entry as text: ids and objects are left to the group's own copy, so only plain values show. */
export function plainValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(plainValue).join(', ');
  return '…';
}

const filled = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some(filled);
  return true;
};

/** The common values without groups left empty (a step nobody touched), as the server expects them. */
export function commonOf(values: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => filled(value)));
}

/** The address that starts a batch from the people list's worklist, filters and picked people. */
export function batchLinkFrom(query: { readonly worklist?: string | null; readonly filters?: Readonly<Record<string, string>>; readonly personIds?: readonly string[] }): string {
  const params = new URLSearchParams({ new: '1' });
  if (query.worklist) params.set('worklist', query.worklist);
  const filters = Object.entries(query.filters ?? {}).filter(([, value]) => value !== '');
  if (filters.length > 0) params.set('f', JSON.stringify(Object.fromEntries(filters)));
  if (query.personIds && query.personIds.length > 0) params.set('persons', query.personIds.join(','));
  return `/huvela/people/batches?${params.toString()}`;
}
