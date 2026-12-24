/**
 * What the Collective Adjustment routes answer, mirrored for the client (it never imports server
 * code), and the pure helpers its screens share: the copy of an explanation line, the lifecycle
 * stages, the before-and-after groups of a row and the client schemas of its forms. No Vue or Nuxt
 * runtime import; tested in `test/client/pay-adjustments.test.ts`.
 */
import { z } from 'zod';

export const ADJUSTMENT_STATES = ['draft', 'previewed', 'pending', 'applied', 'withdrawn'] as const;
export type AdjustmentState = (typeof ADJUSTMENT_STATES)[number];

export const ROW_STATES = ['resolved', 'needs_review', 'excluded'] as const;
export type RowState = (typeof ROW_STATES)[number];

export const LAPSED_DECISIONS = ['continue_as_policy', 'stop_from', 'provisional_pending_successor'] as const;
export type LapsedDecision = (typeof LAPSED_DECISIONS)[number];

export interface ExplanationLine {
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
}

export interface AdjustmentCounts {
  readonly resolved: number;
  readonly needsReview: number;
  readonly excluded: number;
  readonly leavers: number;
}

export interface AdjustmentSummary {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly agreementId: string;
  readonly title: string;
  readonly effectDate: string;
  readonly previousDataBase: string;
  readonly state: AdjustmentState;
  readonly retroactive: boolean;
  readonly counts: AdjustmentCounts;
  readonly approvalCaseId: string | null;
  readonly movementBatchId: string | null;
  readonly createdAt: string;
  readonly appliedAt: string | null;
  readonly version: number;
}

export interface AdjustmentRow {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly state: RowState;
  readonly reason: string | null;
  /** Absent when the viewer's Grant does not cover `compensation` (named in `hidden`). */
  readonly oldAmount?: string | null;
  readonly plannedAmount?: string | null;
  readonly proposedAmount?: string | null;
  readonly explanation?: readonly ExplanationLine[];
  readonly offsets?: readonly { readonly from: string; readonly amount: string }[];
  readonly segments?: readonly { readonly from: string; readonly oldAmount: string; readonly newAmount: string }[];
  readonly note?: string | null;
  readonly currency: string | null;
  readonly payUnit: string | null;
  readonly leaver: boolean;
  readonly endedOn: string | null;
  readonly revised: boolean;
  readonly warnings: readonly { readonly labelKey: string; readonly params?: Readonly<Record<string, string>> }[];
  readonly movementId: string | null;
  readonly closedPeriods: number;
  readonly hidden: readonly string[];
}

export interface AdjustmentDetail extends AdjustmentSummary {
  readonly note: string | null;
  readonly packCode: string;
  readonly rows: readonly AdjustmentRow[];
  readonly hiddenRows: number;
  readonly can: { readonly revise: boolean; readonly preview: boolean; readonly submit: boolean; readonly withdraw: boolean };
}

export interface ReadjustmentClause {
  readonly agreementId: string;
  readonly agreementTitle: string;
  readonly clauseNumber: string;
  readonly clauseTitle: string;
  readonly parameterKey: string;
  readonly clauseVersionId: string;
  readonly revision: number;
  readonly effectDate: string;
  readonly legalEntities: readonly { readonly id: string; readonly name: string; readonly adjustmentId: string | null }[];
}

export interface LapsedClause {
  readonly agreementId: string;
  readonly agreementTitle: string;
  readonly clauseId: string;
  readonly clauseNumber: string;
  readonly clauseTitle: string;
  readonly parameterKey: string;
  readonly parameterLabelKey: string;
  readonly lapsedOn: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly decision: {
    readonly decision: LapsedDecision;
    readonly from: string | null;
    readonly reviewOn: string | null;
    readonly note: string | null;
    readonly version: number;
  } | null;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers

const KEY = 'huvela.pay.adjustments';

/** The copy key of an explanation line (`rate` → `huvela.pay.adjustments.explanation.rate`). */
export const explanationKey = (line: ExplanationLine): string => `${KEY}.explanation.${line.key}`;

/** The copy key of why a row is left for review or excluded. */
export const reasonKey = (reason: string): string => `${KEY}.reasons.${reason}`;

/** The badge colour of a state; the badge always carries the state's word too. */
export function stateColor(state: AdjustmentState): 'neutral' | 'info' | 'warning' | 'success' {
  if (state === 'applied') return 'success';
  if (state === 'pending') return 'warning';
  if (state === 'previewed') return 'info';
  return 'neutral';
}

export function rowColor(state: RowState): 'success' | 'warning' | 'neutral' {
  if (state === 'resolved') return 'success';
  if (state === 'needs_review') return 'warning';
  return 'neutral';
}

/** The lifecycle as a stage track: planned, previewed, decided, applied, and where the adjustment stands. */
export function lifecycleStages(state: AdjustmentState): readonly { readonly id: string; readonly state: 'done' | 'current' | 'waiting' | 'skipped' }[] {
  const order = ['draft', 'previewed', 'pending', 'applied'] as const;
  if (state === 'withdrawn') return order.map(id => ({ id, state: id === 'draft' ? 'done' as const : 'skipped' as const }));
  const reached = order.indexOf(state);
  return order.map((id, index) => ({
    id,
    state: index < reached || (state === 'applied' && index === reached) ? 'done' as const : index === reached ? 'current' as const : 'waiting' as const,
  }));
}

/** The before-and-after groups of a row: the data-base, then each later interval it rebuilds. */
export function rowGroups(row: AdjustmentRow, labels: { readonly dataBase: string; readonly interval: (from: string) => string; readonly amount: string }, money: (amount: string) => string) {
  const shown = (value: string | null | undefined) => (value === null || value === undefined ? null : money(value));
  return [
    { key: 'data_base', label: labels.dataBase, rows: [{ label: labels.amount, before: shown(row.oldAmount), after: shown(row.proposedAmount) }] },
    ...(row.segments ?? []).map(segment => ({
      key: segment.from,
      label: labels.interval(segment.from),
      rows: [{ label: labels.amount, before: money(segment.oldAmount), after: money(segment.newAmount) }],
    })),
  ];
}

/** The rows of a state, or every row when none is chosen. */
export const rowsIn = (rows: readonly AdjustmentRow[], state: string | null): readonly AdjustmentRow[] => (state === null ? rows : rows.filter(row => row.state === state));

export const planSchema = z.object({
  clauseVersionId: z.string().min(1),
  legalEntityId: z.string().min(1),
});

export const reviseSchema = z.object({
  state: z.enum(['resolved', 'excluded']),
  proposedAmount: z.string().trim().max(20),
  note: z.string().trim().min(1).max(500),
});

export const withdrawSchema = z.object({ reason: z.string().trim().min(1).max(500) });

export const lapsedSchema = z.object({
  decision: z.enum(LAPSED_DECISIONS),
  from: z.string(),
  reviewOn: z.string(),
  note: z.string().max(500),
});

/** A key for one opened create form. */
export const newCommandKey = (): string => `pay-adjustments:${globalThis.crypto.randomUUID()}`;
