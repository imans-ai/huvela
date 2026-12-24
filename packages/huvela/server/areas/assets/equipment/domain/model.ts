/**
 * The closed vocabularies of the equipment group (ADR 0083, ADR 0084) and the pure rules over them:
 * which Asset states a step may start from, what an Asset Occurrence does to its Asset, when a
 * Custody is overdue. No I/O: the group's commands call these.
 */
import { LocalDate } from '../../../../kernel/time';

/** How an Asset Type is tracked: one row per numbered thing, or a quantity delivered and returned. */
export const TRACKINGS = ['individual', 'quantity'] as const;
export type Tracking = (typeof TRACKINGS)[number];

/** An Asset's state. `in_custody` is set by a Delivery and cleared by a Return. */
export const ASSET_STATES = ['available', 'reserved', 'in_custody', 'in_repair', 'missing', 'retired'] as const;
export type AssetState = (typeof ASSET_STATES)[number];

/** A Delivery's state: drafted, delivered (the Custodies are open), or cancelled before delivery. */
export const DELIVERY_STATES = ['draft', 'delivered', 'cancelled'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

/** Who holds a Custody (ADR 0084): one Employment Relationship, or a Work Location for shared equipment. */
export const HOLDER_KINDS = ['relationship', 'work_location'] as const;
export type HolderKind = (typeof HOLDER_KINDS)[number];

/** The condition recorded at delivery and at return. "Lost" is an Asset Occurrence, never a condition. */
export const CONDITIONS = ['good', 'worn', 'damaged', 'not_working', 'incomplete'] as const;
export type Condition = (typeof CONDITIONS)[number];

/** Why a Custody closed: returned, carried over to another relationship, replaced, or written off. */
export const RETURN_REASONS = ['returned', 'transferred', 'replaced', 'written_off', 'recatalogued'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

/** A Custody is open until a Return closes it. */
export const CUSTODY_STATES = ['open', 'closed'] as const;
export type CustodyState = (typeof CUSTODY_STATES)[number];

/** A Provision line: planned, reserved (an Asset picked), delivered, or waived with a reason. */
export const PROVISION_STATES = ['planned', 'reserved', 'delivered', 'waived'] as const;
export type ProvisionState = (typeof PROVISION_STATES)[number];

/** Where a Provision line came from: a Kit line, an Asset Request, or a Custodian by hand. */
export const PROVISION_ORIGINS = ['kit', 'request', 'manual'] as const;
export type ProvisionOrigin = (typeof PROVISION_ORIGINS)[number];

/** An Asset Request: waiting for approval, approved (a Provision exists), rejected or withdrawn. */
export const REQUEST_STATES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** What happened to an item under Custody. */
export const OCCURRENCE_KINDS = ['loss', 'theft', 'damage', 'malfunction', 'not_returned', 'not_received'] as const;
export type OccurrenceKind = (typeof OCCURRENCE_KINDS)[number];

/** How an occurrence ended. `repair` keeps the Asset in repair until it is saved back as available. */
export const OCCURRENCE_OUTCOMES = ['repair', 'replace', 'write_off', 'recovered', 'no_action'] as const;
export type OccurrenceOutcome = (typeof OCCURRENCE_OUTCOMES)[number];

/** A return-due line: open, dispatched by a remote worker, received (a Return exists), or cancelled. */
export const RETURN_DUE_STATES = ['open', 'dispatched', 'received', 'cancelled'] as const;
export type ReturnDueState = (typeof RETURN_DUE_STATES)[number];

/** The Asset states from which an Asset may be reserved or delivered. */
export const DELIVERABLE_STATES: readonly AssetState[] = ['available', 'reserved'];

/** Whether an Asset in `state` may be reserved for a Provision line. */
export function canReserve(state: AssetState): boolean {
  return state === 'available';
}

/** Whether an Asset in `state` may be delivered (a reservation is for the line that holds it). */
export function canDeliver(state: AssetState, reservedForThisLine: boolean): boolean {
  return state === 'available' || (state === 'reserved' && reservedForThisLine);
}

/** Whether an Asset may be retired: never while someone holds it. */
export function canRetire(state: AssetState): boolean {
  return state !== 'in_custody' && state !== 'retired';
}

/** The state an Asset goes to when an occurrence is reported about it, or `null` when it keeps its state. */
export function stateOnReport(kind: OccurrenceKind): AssetState | null {
  if (kind === 'loss' || kind === 'theft') return 'missing';
  return null;
}

/**
 * The state an Asset goes to when an occurrence about it is resolved, given whether its Custody is
 * still open, or `null` when it keeps its state. A repair takes it to the repair shop; a write-off
 * retires it; a recovered item goes back to its holder, or to the shelf when the Custody closed.
 */
export function stateOnResolve(outcome: OccurrenceOutcome, custodyOpen: boolean): AssetState | null {
  if (outcome === 'repair') return 'in_repair';
  if (outcome === 'write_off') return 'retired';
  if (outcome === 'recovered') return custodyOpen ? 'in_custody' : 'available';
  return null;
}

/** The state an Asset goes to when it comes back, by the condition it came back in. */
export function stateOnReturn(condition: Condition): AssetState {
  return condition === 'damaged' || condition === 'not_working' ? 'in_repair' : 'available';
}

/** How late an open Custody is on a date: `null` with no expected return or not yet due. */
export function overdueDays(expectedReturn: LocalDate | null, on: LocalDate): number | null {
  if (expectedReturn === null || expectedReturn >= on) return null;
  return LocalDate.daysBetween(expectedReturn, on);
}

/** Whether a Custody is past its grace period (default 10 days): the moment a `not_returned` occurrence opens. */
export function pastGrace(expectedReturn: LocalDate | null, on: LocalDate, graceDays: number): boolean {
  const late = overdueDays(expectedReturn, on);
  return late !== null && late > graceDays;
}

/** The default grace period after an expected return before a `not_returned` occurrence opens. */
export const DEFAULT_GRACE_DAYS = 10;

/** How long a reservation holds an Asset before it falls back to the shelf. */
export const RESERVATION_DAYS = 30;
