/**
 * The states of a Reorganization. Pure.
 *
 * `draft` (unlimited) → `pending` (submitted, its Approval Case open; a unit may be in only one
 * pending plan) → `applied` (every row written, future-dated) | `rejected` | `withdrawn`. An applied
 * plan becomes `cancelled` when cancelled before its date. A plan that no longer holds when it is
 * revalidated (submitted or applied) goes back to `draft`, saying why.
 */
export const REORGANIZATION_STATES = ['draft', 'pending', 'applied', 'rejected', 'withdrawn', 'cancelled'] as const;
export type ReorganizationState = (typeof REORGANIZATION_STATES)[number];

/** The states in which a plan holds its units against other plans. */
export const HOLDING_STATES: readonly ReorganizationState[] = ['pending'];

/** Whether a plan in this state may be edited. */
export const isEditable = (state: ReorganizationState): boolean => state === 'draft';
