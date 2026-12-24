/**
 * Who sees what of a career history. Pure.
 *
 * - The person (`self`) sees their own story: applied Movements with their reason class (never the
 *   Organization's reason code) and the groups whose class the self rule reads; no internal notes.
 * - The line manager (`manager`) sees `employment` entries of the relationship they manage: applied
 *   Movements, groups of classes they read (a pay change without amounts unless a Grant covers
 *   `compensation`), and no exit reasons.
 * - HR (`hr`) sees what its Grant covers, with reason codes; with the toggle, Corrections and
 *   cancelled Movements too.
 * - Colleagues see nothing: they are not an audience.
 *
 * By default a corrected Movement shows the corrected outcome (the latest applied Correction's
 * values, marked as corrected) and the Correction itself is folded into it.
 */
import type { MovementState, MovementType } from '../../../relationships/core/domain/movement-types';

/** The audiences, by how much of a relationship's story they see. */
export const AUDIENCES = ['manager', 'self', 'hr'] as const;
export type Audience = (typeof AUDIENCES)[number];

/** Whether an audience reaches an entry's floor. */
export const reaches = (audience: Audience, floor: Audience): boolean => AUDIENCES.indexOf(audience) >= AUDIENCES.indexOf(floor);

/** The types whose reason is an exit reason, never shown to the manager. */
const EXIT_TYPES: readonly MovementType[] = ['termination'];

export interface HistoryGroupInput<V = unknown> {
  readonly code: string;
  readonly dataClass: string;
  readonly value: V;
}

/** A Movement as the history reads it. */
export interface HistoryMovementInput<V = unknown> {
  readonly id: string;
  readonly relationshipId: string;
  readonly type: MovementType;
  readonly state: MovementState;
  readonly reasonCode: string | null;
  readonly reasonClass: string | null;
  readonly effectiveDate: string;
  readonly correctsMovementId: string | null;
  readonly appliedAt: string | null;
  readonly groups: readonly HistoryGroupInput<V>[];
}

export interface HistoryGroupOutput<V = unknown> {
  readonly code: string;
  /** `null` when the viewer does not read the group's class: the entry still says what kind of change it was. */
  readonly value: V | null;
  readonly hidden: boolean;
}

export interface HistoryMovementOutput<V = unknown> {
  readonly id: string;
  readonly relationshipId: string;
  readonly type: MovementType;
  readonly state: MovementState;
  readonly effectiveDate: string;
  /** The Organization's reason code: HR only. */
  readonly reasonCode: string | null;
  /** The reason class: not for the manager on an exit. */
  readonly reasonClass: string | null;
  /** The values shown come from a later Correction. */
  readonly corrected: boolean;
  /** This entry is itself a Correction (shown only with the HR toggle). */
  readonly correction: boolean;
  readonly correctsMovementId: string | null;
  readonly groups: readonly HistoryGroupOutput<V>[];
}

/**
 * The Movement entries an audience sees, newest effective date first, given the classes it reads
 * about the relationship (per relationship, from the access module).
 */
export function movementEntries<V>(
  movements: readonly HistoryMovementInput<V>[],
  input: { audience: Audience; includeAll: boolean; classes: (relationshipId: string) => ReadonlySet<string> },
): HistoryMovementOutput<V>[] {
  const showAll = input.audience === 'hr' && input.includeAll;
  const latestCorrection = new Map<string, HistoryMovementInput<V>>();
  for (const movement of movements) {
    if (movement.correctsMovementId === null || movement.state !== 'applied') continue;
    const known = latestCorrection.get(movement.correctsMovementId);
    if (!known || (known.appliedAt ?? '') < (movement.appliedAt ?? '')) latestCorrection.set(movement.correctsMovementId, movement);
  }
  const out: HistoryMovementOutput<V>[] = [];
  for (const movement of movements) {
    const isCorrection = movement.correctsMovementId !== null;
    const visibleState = movement.state === 'applied' || (showAll && movement.state === 'cancelled');
    if (!visibleState) continue;
    if (isCorrection && !showAll) continue;
    const classes = input.classes(movement.relationshipId);
    if (!classes.has('employment')) continue;
    const correction = showAll ? undefined : latestCorrection.get(movement.id);
    const source = correction ?? movement;
    const exit = EXIT_TYPES.includes(movement.type);
    out.push({
      id: movement.id,
      relationshipId: movement.relationshipId,
      type: movement.type,
      state: movement.state,
      effectiveDate: movement.effectiveDate,
      reasonCode: input.audience === 'hr' ? source.reasonCode : null,
      reasonClass: input.audience === 'manager' && exit ? null : source.reasonClass,
      corrected: correction !== undefined || (showAll && latestCorrection.has(movement.id)),
      correction: isCorrection,
      correctsMovementId: movement.correctsMovementId,
      groups: source.groups.map((group) => {
        const hidden = !classes.has(group.dataClass);
        return { code: group.code, value: hidden ? null : group.value, hidden };
      }),
    });
  }
  return out.sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : a.effectiveDate > b.effectiveDate ? -1 : 0));
}

/** Whether a contributed entry is shown to an audience that reads `classes` about its relationship. */
export const contributionVisible = (entry: { floor: Audience; dataClass: string }, audience: Audience, classes: ReadonlySet<string>): boolean =>
  reaches(audience, entry.floor) && classes.has(entry.dataClass);
