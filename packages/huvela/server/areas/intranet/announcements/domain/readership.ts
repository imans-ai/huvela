/**
 * Readership aggregates (ADR 0142): totals for the whole Audience are live; a breakdown by one
 * dimension exists only at the frozen checkpoints, with cells under five suppressed and
 * complementary suppression, and none at all for an Audience under ten. Pure: the checkpoint work
 * gathers the counts and this decides what may be stored.
 */

/** The fixed checkpoints of a breakdown. */
export const CHECKPOINTS = ['day_3', 'day_7', 'due', 'expiry'] as const;
export type Checkpoint = (typeof CHECKPOINTS)[number];

/** The one dimension a breakdown is by. */
export const DIMENSIONS = ['legal_entity', 'establishment', 'unit'] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** A cell under this many addressed people is shown as "fewer than 5". */
export const CELL_MINIMUM = 5;

/** No breakdown at all below this many addressed people. */
export const BREAKDOWN_MINIMUM = 10;

/** The counts of one Audience or one cell. Attested is never added into confirmed. */
export interface ReadershipCounts {
  readonly addressed: number;
  /** Addressed people with a linked sign-in. */
  readonly signIn: number;
  readonly opened: number;
  readonly confirmedPersonal: number;
  readonly confirmedKiosk: number;
  readonly attested: number;
  readonly pending: number;
  readonly notApplicable: number;
}

export const ZERO_COUNTS: ReadershipCounts = { addressed: 0, signIn: 0, opened: 0, confirmedPersonal: 0, confirmedKiosk: 0, attested: 0, pending: 0, notApplicable: 0 };

export interface Cell {
  readonly key: string;
  readonly counts: ReadershipCounts;
}

/** A cell as stored: its counts, or `null` when suppressed. */
export interface StoredCell {
  readonly key: string;
  readonly counts: ReadershipCounts | null;
}

/**
 * The cells that may be stored for a breakdown: every cell under five is suppressed, and when only
 * one cell would be suppressed the next smallest is too, so that it cannot be worked out from the
 * total. `null` when the Audience is under ten.
 */
export function suppressCells(cells: readonly Cell[]): StoredCell[] | null {
  const total = cells.reduce((sum, cell) => sum + cell.counts.addressed, 0);
  if (total < BREAKDOWN_MINIMUM) return null;
  const hidden = new Set(cells.filter(cell => cell.counts.addressed < CELL_MINIMUM).map(cell => cell.key));
  if (hidden.size === 1) {
    const next = [...cells].filter(cell => !hidden.has(cell.key)).sort((a, b) => a.counts.addressed - b.counts.addressed || a.key.localeCompare(b.key))[0];
    if (next) hidden.add(next.key);
  }
  return [...cells].sort((a, b) => a.key.localeCompare(b.key)).map(cell => ({ key: cell.key, counts: hidden.has(cell.key) ? null : cell.counts }));
}

/** Adds one person's contribution to counts. */
export function addTo(counts: ReadershipCounts, part: Partial<ReadershipCounts>): ReadershipCounts {
  return {
    addressed: counts.addressed + (part.addressed ?? 0),
    signIn: counts.signIn + (part.signIn ?? 0),
    opened: counts.opened + (part.opened ?? 0),
    confirmedPersonal: counts.confirmedPersonal + (part.confirmedPersonal ?? 0),
    confirmedKiosk: counts.confirmedKiosk + (part.confirmedKiosk ?? 0),
    attested: counts.attested + (part.attested ?? 0),
    pending: counts.pending + (part.pending ?? 0),
    notApplicable: counts.notApplicable + (part.notApplicable ?? 0),
  };
}
