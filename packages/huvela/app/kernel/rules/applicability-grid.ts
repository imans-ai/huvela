/**
 * Applicability by Establishment as a grid (ADR 0005): Establishments as rows, agreements as
 * columns, and in each cell the Applicability Decision that holds there. Pure: no Vue, no Nuxt.
 *
 * Every cell has a state, so none is ever blank: a confirmed outcome (`applies`, `does_not_apply`,
 * `uncertain`, `conflict`), a proposal that waits for a person (`waiting_<proposed outcome>`), an
 * agreement that covers the Establishment but has no proposal yet (`not_proposed`), or one whose
 * scope does not cover it (`out_of_scope`).
 */
import type { AgreementApplicability, ApplicabilityOverview, DecisionView, EstablishmentApplicability, ProposalOutcome, TermStatus } from './agreements-types';

export type ApplicabilityCellState
  = | 'applies'
    | 'does_not_apply'
    | 'uncertain'
    | 'conflict'
    | 'waiting_applies'
    | 'waiting_does_not_apply'
    | 'waiting_uncertain'
    | 'not_proposed'
    | 'out_of_scope';

/** Every state, in the order a legend lists them. */
export const APPLICABILITY_CELL_STATES: readonly ApplicabilityCellState[] = [
  'applies', 'does_not_apply', 'uncertain', 'conflict', 'waiting_applies', 'waiting_does_not_apply', 'waiting_uncertain', 'not_proposed', 'out_of_scope',
];

/** The icon of each state: its shape says the state together with its label, never colour alone. */
export const APPLICABILITY_CELL_ICONS: Readonly<Record<ApplicabilityCellState, string>> = {
  applies: 'i-lucide-circle-check',
  does_not_apply: 'i-lucide-circle-minus',
  uncertain: 'i-lucide-circle-help',
  conflict: 'i-lucide-triangle-alert',
  waiting_applies: 'i-lucide-hourglass',
  waiting_does_not_apply: 'i-lucide-hourglass',
  waiting_uncertain: 'i-lucide-hourglass',
  not_proposed: 'i-lucide-circle-dashed',
  out_of_scope: 'i-lucide-minus',
};

export interface ApplicabilityRow {
  readonly key: string;
  readonly name: string;
  readonly legalEntityName: string;
  readonly establishment: EstablishmentApplicability;
}

export interface ApplicabilityColumn {
  readonly key: string;
  readonly title: string;
  readonly instrument: string;
  readonly status: TermStatus;
}

export interface ApplicabilityCell {
  /** The Establishment's id. */
  readonly row: string;
  /** The agreement's id. */
  readonly column: string;
  readonly state: ApplicabilityCellState;
  /** The agreement as it applies to this Establishment; `null` when its scope does not cover it. */
  readonly agreement: AgreementApplicability | null;
  readonly decision: DecisionView | null;
}

export interface ApplicabilityGrid {
  readonly rows: readonly ApplicabilityRow[];
  readonly columns: readonly ApplicabilityColumn[];
  /** One per row and column, row by row. */
  readonly cells: readonly ApplicabilityCell[];
}

/** The state a decision gives its cell; `null` is an agreement in scope with no proposal yet. */
export function cellState(decision: Pick<DecisionView, 'state' | 'outcome' | 'proposed'> | null): ApplicabilityCellState {
  if (decision === null) return 'not_proposed';
  if (decision.state === 'proposed') return waiting(decision.proposed);
  return decision.outcome;
}

const WAITING: Readonly<Record<ProposalOutcome, ApplicabilityCellState>> = {
  applies: 'waiting_applies',
  does_not_apply: 'waiting_does_not_apply',
  uncertain: 'waiting_uncertain',
};

const waiting = (proposed: ProposalOutcome): ApplicabilityCellState => WAITING[proposed];

/** The overview as rows, columns (agreements in the order they first appear) and one cell for each pair. */
export function applicabilityGrid(overview: Pick<ApplicabilityOverview, 'establishments'>): ApplicabilityGrid {
  const columns = new Map<string, ApplicabilityColumn>();
  for (const establishment of overview.establishments) {
    for (const item of establishment.agreements) {
      if (!columns.has(item.agreementId)) columns.set(item.agreementId, { key: item.agreementId, title: item.title, instrument: item.instrument, status: item.status });
    }
  }
  const rows = overview.establishments
    .filter(establishment => establishment.agreements.length > 0)
    .map((establishment): ApplicabilityRow => ({ key: establishment.id, name: establishment.name, legalEntityName: establishment.legalEntityName, establishment }));
  const cells = rows.flatMap(row => [...columns.values()].map((column): ApplicabilityCell => {
    const agreement = row.establishment.agreements.find(item => item.agreementId === column.key) ?? null;
    if (!agreement) return { row: row.key, column: column.key, state: 'out_of_scope', agreement: null, decision: null };
    return { row: row.key, column: column.key, state: cellState(agreement.decision), agreement, decision: agreement.decision };
  }));
  return { rows, columns: [...columns.values()], cells };
}

/** The cell of a grid at a row and a column, or `null`. */
export function gridCell(grid: ApplicabilityGrid, row: string, column: string): ApplicabilityCell | null {
  return grid.cells.find(cell => cell.row === row && cell.column === column) ?? null;
}

const HASH = '#decision:';

/** The link a cell opens on a phone (the grid's list follows a link): a hash on the same page. */
export function cellHash(cell: Pick<ApplicabilityCell, 'row' | 'column'>): string {
  return `${HASH}${encodeURIComponent(cell.row)}:${encodeURIComponent(cell.column)}`;
}

/** The row and column a hash names, or `null`. */
export function parseCellHash(hash: string): { row: string; column: string } | null {
  if (!hash.startsWith(HASH)) return null;
  const [row, column, ...rest] = hash.slice(HASH.length).split(':');
  if (!row || !column || rest.length > 0) return null;
  try {
    return { row: decodeURIComponent(row), column: decodeURIComponent(column) };
  }
  catch {
    return null;
  }
}
