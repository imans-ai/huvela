/**
 * The Movement lifecycle (ADR 0015 item 3). Pure.
 *
 * `draft` → `pending` (its Approval Case, and the Acceptances the pack requires) → `applied` |
 * `rejected` | `withdrawn`; an applied Movement whose effective date is still ahead may be
 * `cancelled`; a past one is corrected by a Correction Movement; a Movement whose based-on rows
 * changed before it was applied goes back to its author as `stale`, from which it is proposed again.
 * A Movement decided elsewhere is `authorized` between its decision and its release (ADR 0175;
 * `domain/authority.ts`).
 */
import type { MovementState, MovementType } from '../../../relationships/core/domain/movement-types';

/** The types proposed here. `termination` and `reinstatement` belong to `relationships/chains`. */
export const PROPOSABLE_TYPES = ['hire', 'job_change', 'transfer', 'pay_change', 'reporting_change', 'contract_change'] as const satisfies readonly MovementType[];
export type ProposableType = (typeof PROPOSABLE_TYPES)[number];

/** The types the manager of the relationship may start, besides HR. */
export const MANAGER_TYPES = ['job_change', 'transfer', 'reporting_change'] as const satisfies readonly MovementType[];

/** The Request Type of a Movement: one per type, and one for every Correction Movement. */
export const CORRECTION_REQUEST = 'people.correction_movement';
export const requestTypeOf = (type: MovementType, correction: boolean): string => (correction ? CORRECTION_REQUEST : `people.${type}`);

/** Who is proposing: HR (`huvela.movements.manage`) or the manager of the relationship (`huvela.movements.request`). */
export type Proposer = 'hr' | 'manager';

export const isProposable = (type: MovementType): type is ProposableType => (PROPOSABLE_TYPES as readonly string[]).includes(type);
export const managerMayStart = (type: MovementType): boolean => (MANAGER_TYPES as readonly string[]).includes(type);

/** The states from which a Movement may still be edited by proposing it again. */
export const EDITABLE_STATES = ['draft', 'stale'] as const satisfies readonly MovementState[];
export const isEditable = (state: MovementState): boolean => (EDITABLE_STATES as readonly string[]).includes(state);

/** What a Movement's Approval Case resolved to, and the state the Movement moves to. */
export type CaseResolution = 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled';

/**
 * The Movement's next state when its case resolves. An approved case applies the Movement unless it
 * is stale or still waits for a blocking Acceptance (it then stays `pending` until the Acceptance
 * arrives). A returned case gives the draft back to its author.
 */
export function afterResolution(input: { resolution: CaseResolution; stale: boolean; waitingForAcceptance: boolean }): 'apply' | MovementState {
  switch (input.resolution) {
    case 'approved':
      if (input.stale) return 'stale';
      return input.waitingForAcceptance ? 'pending' : 'apply';
    case 'rejected':
      return 'rejected';
    case 'returned':
      return 'draft';
    case 'withdrawn':
    case 'expired':
    case 'cancelled':
      return 'withdrawn';
  }
}

/**
 * The groups whose row in force on the effective date is no longer the one the Movement was based
 * on (`null`: there was none). Empty when the Movement may still be applied.
 */
export function staleGroups(basedOn: Readonly<Record<string, string | null>>, current: Readonly<Record<string, string | null>>): string[] {
  return Object.keys(basedOn).filter(code => (basedOn[code] ?? null) !== (current[code] ?? null)).sort();
}

/** Why a Movement cannot be cancelled, or `null` when it can: only an applied Movement whose effective date is still ahead. */
export function cancellationRefusal(movement: { state: MovementState; effectiveDate: string; type: MovementType }, today: string): string | null {
  if (movement.state !== 'applied') return 'not_applied';
  if (movement.type === 'hire') return 'cancel_the_relationship';
  if (movement.effectiveDate <= today) return 'already_effective';
  return null;
}

/**
 * Why a Movement cannot be corrected, or `null` when it can: only an applied Movement whose
 * effective date has arrived (a future one is cancelled instead), and never a Correction itself
 * (the original is corrected again, so the chain stays one level deep).
 */
export function correctionRefusal(movement: { state: MovementState; effectiveDate: string; correctsMovementId: string | null }, today: string): string | null {
  if (movement.state !== 'applied') return 'not_applied';
  if (movement.correctsMovementId !== null) return 'correct_the_original';
  if (movement.effectiveDate > today) return 'cancel_instead';
  return null;
}

/** A Movement is retroactive when it takes effect before today: its rows touch dates a Period Lock may hold. */
export const isRetroactive = (effectiveDate: string, today: string): boolean => effectiveDate < today;

/** A `transfer` must change the unit or the work setting; `unit` is the assignment's. */
export function transferMovesSomething(changes: Readonly<Record<string, unknown>>, before: Readonly<Record<string, unknown>>): boolean {
  const unitOf = (value: unknown) => (value && typeof value === 'object' ? (value as { unitId?: unknown }).unitId ?? null : null);
  const settingChanged = changes.work_setting !== undefined && JSON.stringify(changes.work_setting) !== JSON.stringify(before.work_setting ?? null);
  const unitChanged = changes.assignment !== undefined && unitOf(changes.assignment) !== unitOf(before.assignment ?? null);
  return settingChanged || unitChanged;
}

/** The groups a Movement's values actually change against what was in force, by JSON equality of the shaped values. */
export function changedGroups(changes: Readonly<Record<string, unknown>>, before: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(changes).filter(code => JSON.stringify(changes[code]) !== JSON.stringify(before[code] ?? null)).sort();
}
