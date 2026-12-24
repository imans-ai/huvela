/**
 * Cost Allocation rows and Cost Centre parents, as pure functions (ADR 0016 item 7).
 *
 * - `checkAllocation`: a relationship's split across Cost Centres. Each share is an exact decimal
 *   text (at most four places, more than 0 and at most 1), a centre appears once, and the shares
 *   add up to exactly 1. Decimals are compared as whole numbers of ten-thousandths, never as
 *   floating point.
 * - `costCentreCycle`: whether giving a centre a parent would make it its own ancestor.
 */
import type { Id } from '../../../../kernel/ids';

export interface AllocationRow {
  readonly costCentreId: Id;
  /** A decimal text such as `'0.6'`. */
  readonly share: string;
}

export type AllocationIssue = 'empty' | 'share_format' | 'share_range' | 'duplicate_centre' | 'sum_not_one';

export interface AllocationAccepted {
  readonly valid: true;
  readonly rows: readonly AllocationRow[];
}

export interface AllocationRefused {
  readonly valid: false;
  readonly issue: AllocationIssue;
  /** The row that is wrong, or `null` for the allocation as a whole. */
  readonly index: number | null;
}

export type AllocationCheck = AllocationAccepted | AllocationRefused;

const SCALE = 4;
const ONE = 10 ** SCALE;
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.(\d{1,4}))?$/;

/** A share in ten-thousandths, or `null` when it is not a decimal text of at most four places. */
export function shareUnits(share: string): number | null {
  const text = share.trim();
  const match = DECIMAL.exec(text);
  if (!match) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * ONE + Number(fraction.padEnd(SCALE, '0'));
}

/** A share written back without trailing zeros (`'0.60'` → `'0.6'`, `'1.0'` → `'1'`). */
function canonicalShare(units: number): string {
  const whole = Math.floor(units / ONE);
  const fraction = String(units % ONE).padStart(SCALE, '0').replace(/0+$/, '');
  return fraction === '' ? String(whole) : `${whole}.${fraction}`;
}

/** Checks an allocation and returns it with its shares written canonically. */
export function checkAllocation(rows: readonly AllocationRow[]): AllocationCheck {
  if (rows.length === 0) return { valid: false, issue: 'empty', index: null };
  const seen = new Set<Id>();
  let total = 0;
  const canonical: AllocationRow[] = [];
  for (const [index, row] of rows.entries()) {
    const units = shareUnits(row.share);
    if (units === null) return { valid: false, issue: 'share_format', index };
    if (units <= 0 || units > ONE) return { valid: false, issue: 'share_range', index };
    if (seen.has(row.costCentreId)) return { valid: false, issue: 'duplicate_centre', index };
    seen.add(row.costCentreId);
    total += units;
    canonical.push({ costCentreId: row.costCentreId, share: canonicalShare(units) });
  }
  if (total !== ONE) return { valid: false, issue: 'sum_not_one', index: null };
  return { valid: true, rows: canonical };
}

/**
 * Whether making `parentId` the parent of `id` closes a loop, given every centre's current parent.
 * Returns the loop walked from the new parent, or `null`.
 */
export function costCentreCycle(parents: ReadonlyMap<Id, Id | null>, id: Id, parentId: Id | null): Id[] | null {
  const path: Id[] = [];
  let current = parentId;
  while (current !== null) {
    path.push(current);
    if (current === id) return path;
    if (path.length > parents.size + 1) return path;
    current = parents.get(current) ?? null;
  }
  return null;
}
