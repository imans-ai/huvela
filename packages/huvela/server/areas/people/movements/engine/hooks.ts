/**
 * The two hooks other areas put on Movements (ADR 0175). Neither is
 * an authority: a Movement is still decided by its own Approval Case (or one registered
 * authority).
 *
 * - **Reviews** (`registerMovementReview(area, fn)`, from the area's composition file): an advisory
 *   reading of the whole proposal (compensation's range check). Its warnings appear on the proposal
 *   (the form, the consequence panel, the Movement page, a batch row) and never block it; a review
 *   that fails is shown as one warning that it could not run.
 * - **Guards** (`registerMovementGuard(type, fn)`, from the guarding area's composition file): a
 *   precondition of a Movement type (journeys: a `termination` carries an Offboarding Case reference
 *   with a current assessment). A guard that refuses is an error finding: the draft is kept, and its
 *   submission is refused until the guard holds. Guards are not run for a Correction Movement (it
 *   corrects what was decided), nor for a Movement an Import Run proposed; the halves of a transfer
 *   between Legal Entities are decided by their own case and never reach the guards.
 *
 * Both read a `ProposedMovement`: the subject, the type, the date, the reason, the validated values
 * and what was in force, the origin and, for a termination, its route facts. Both run inside the
 * caller's transaction and must only read. `register*` returns its unregistration, for tests.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_TYPES, type MovementOrigin, type MovementType, type TerminationFacts } from '../../relationships/core/domain/movement-types';
import type { RelationshipKind } from '../../relationships/core/domain/traits';
import type { MovementFinding } from '../../relationships/core/movements';
import { refuse } from './errors';

/** A Movement as a review or a guard reads it. */
export interface ProposedMovement {
  /** `null` before it is saved (the consequence panel, a batch row). */
  readonly movementId: Id | null;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly country: string;
  readonly kind: RelationshipKind;
  readonly type: MovementType;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  /** The validated absolute values by fact-group code. */
  readonly changes: Readonly<Record<string, unknown>>;
  /** What was in force for those groups, by code (absent: nothing). */
  readonly before: Readonly<Record<string, unknown>>;
  readonly origin: MovementOrigin | null;
  /** A termination's Modality, initiator and protection outcome; `null` for other types. */
  readonly termination: TerminationFacts | null;
  /** The Movement it corrects, for a Correction Movement. */
  readonly correctsMovementId: Id | null;
}

/** One warning of a review: copy in the reviewing area's locale files. */
export interface MovementReviewWarning {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  /** A fact group the Movement carries, so the form points at it; otherwise the warning is about the whole proposal. */
  readonly group?: string | null;
  readonly field?: readonly string[];
}

/** An area's advisory review of a whole proposal. */
export type MovementReviewer = (ctx: OperationContext, proposal: ProposedMovement) => Promise<readonly MovementReviewWarning[]>;

/** Why a guard refuses: copy in the guarding area's locale files. */
export interface MovementRefusal {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** A precondition of a Movement type: `null` when it holds. */
export type MovementGuard = (ctx: OperationContext, proposal: ProposedMovement) => Promise<MovementRefusal | null>;

/** A module folder: `journeys`, `occupational-health`. */
const AREA = /^[a-z][a-z0-9-]*$/;
const LONGEST_REF = 200;
/** The `import` kernel: a Movement its Import Run proposed is not guarded. */
const IMPORT_AREA = 'import';

const reviewers = new Map<string, MovementReviewer>();
const guards = new Map<MovementType, MovementGuard[]>();

/** Registers an area's review of every proposal, from its composition file; one per area. */
export function registerMovementReview(area: string, review: MovementReviewer): () => void {
  if (!AREA.test(area)) throw new TypeError(`Movement review: ${area} is not a module folder`);
  const taken = reviewers.get(area);
  if (taken && taken !== review) throw new TypeError(`Movement review of ${area} is registered twice`);
  reviewers.set(area, review);
  return () => {
    if (reviewers.get(area) === review) reviewers.delete(area);
  };
}

/** Registers a precondition of a Movement type, from the guarding area's composition file. */
export function registerMovementGuard(type: MovementType, guard: MovementGuard): () => void {
  if (!(MOVEMENT_TYPES as readonly string[]).includes(type)) throw new TypeError(`Movement guard: ${type} is not a Movement type`);
  const list = guards.get(type) ?? [];
  if (!list.includes(guard)) guards.set(type, [...list, guard]);
  return () => {
    guards.set(type, (guards.get(type) ?? []).filter(item => item !== guard));
  };
}

/** The reviews' warnings, as findings that never block. */
async function reviewFindings(ctx: OperationContext, proposal: ProposedMovement): Promise<MovementFinding[]> {
  const findings: MovementFinding[] = [];
  for (const [area, review] of reviewers) {
    let warnings: readonly MovementReviewWarning[];
    try {
      warnings = await review(ctx, proposal);
    }
    catch {
      findings.push({ severity: 'warning', group: 'review', field: [], labelKey: 'huvela.people.movements_engine.review.area_unavailable', params: { area } });
      continue;
    }
    for (const warning of warnings) {
      const group = warning.group && proposal.changes[warning.group] !== undefined ? warning.group : 'review';
      findings.push({ severity: 'warning', group, field: [...(warning.field ?? [])], labelKey: warning.labelKey, ...(warning.params ? { params: warning.params } : {}) });
    }
  }
  return findings;
}

/** The guards' refusals, as error findings (none for a Correction or an import). */
async function guardFindings(ctx: OperationContext, proposal: ProposedMovement): Promise<MovementFinding[]> {
  if (proposal.correctsMovementId !== null || proposal.origin?.area === IMPORT_AREA) return [];
  const findings: MovementFinding[] = [];
  for (const guard of guards.get(proposal.type) ?? []) {
    const refusal = await guard(ctx, proposal);
    if (refusal) findings.push({ severity: 'error', group: 'movement', field: [], labelKey: refusal.labelKey, ...(refusal.params ? { params: refusal.params } : {}) });
  }
  return findings;
}

/** What the registered guards and reviews say of a proposal: the guards' errors first, then the reviews' warnings. */
export async function hookFindings(ctx: OperationContext, proposal: ProposedMovement): Promise<MovementFinding[]> {
  return [...await guardFindings(ctx, proposal), ...await reviewFindings(ctx, proposal)];
}

/** An origin as a caller gives it, checked: a module folder and a reference of at most 200 characters. */
export function checkOrigin(origin: MovementOrigin | null | undefined): MovementOrigin | null {
  if (origin === null || origin === undefined) return null;
  const ref = typeof origin.ref === 'string' ? origin.ref.trim() : '';
  if (typeof origin.area !== 'string' || !AREA.test(origin.area)) throw refuse('invalid_input', 'origin_invalid', ['origin', 'area']);
  if (ref === '' || ref.length > LONGEST_REF) throw refuse('invalid_input', 'origin_invalid', ['origin', 'ref']);
  return { area: origin.area, ref };
}

/** A stored Movement's origin. */
export const originOf = (row: { readonly originArea: string | null; readonly originRef: string | null }): MovementOrigin | null =>
  (row.originArea && row.originRef ? { area: row.originArea, ref: row.originRef } : null);
