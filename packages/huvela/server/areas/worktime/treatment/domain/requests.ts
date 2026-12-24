/**
 * The rules of a Treatment Request, as pure functions over plain values.
 *
 * - An operation is `include` (an instant and a zone, a reason), `disregard` (an original punch and a
 *   reason) or `pair` (an original punch and a direction or an Operational-Day hint, never an
 *   instant). Never allowed: an instant on a `pair`, a `disregard` without a reason, two operations
 *   on the same punch, an inclusion far from the day it is for.
 * - A Justification names a deviation, a reason and a disposition; `compensate_from_bank` is a
 *   proposal the hour bank validates at closing.
 * - The request's state machine: what each state may become, and whether a state is still open.
 */
import { Instant, LocalDate, type TimeZone } from '../../../../kernel/time';
import type { Deviation, Disposition, MarkDirection, OperationKind, TreatmentOrigin, TreatmentState } from '../schema';

export interface OperationInput {
  readonly kind: OperationKind;
  readonly targetJournalId?: string | null;
  readonly instant?: Instant | null;
  readonly timeZone?: TimeZone | null;
  readonly direction?: MarkDirection | null;
  readonly pairDay?: LocalDate | null;
  readonly reasonCode?: string | null;
  readonly note?: string | null;
}

export interface JustificationInput {
  readonly deviation: Deviation;
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly seconds?: number | null;
  readonly evidenceDocumentIds?: readonly string[];
  readonly note?: string | null;
}

/** One problem with a request's content: a rule code and the input path it is about. */
export interface RequestProblem {
  readonly rule: string;
  readonly path: readonly (string | number)[];
}

/** An original punch the request may name (one of the relationship's marks around the day). */
export interface KnownMark {
  readonly journalId: string;
  readonly punchedAt: Instant;
}

/** How far before or after the Operational Day an included mark may lie (a night shift crosses midnight). */
export const INCLUDE_WINDOW_DAYS = 1;
export const MAX_OPERATIONS = 20;
export const MAX_JUSTIFICATIONS = 10;
export const MAX_EVIDENCE = 5;
/** The most items one bulk Justification holds. */
export const MAX_BULK_ITEMS = 500;

/**
 * Checks a request's operations and Justifications. `reasonRequired` is true for HR's direct
 * application; a `disregard` always needs a reason (its own or the request's).
 */
export function checkRequest(input: {
  readonly day: LocalDate;
  readonly operations: readonly OperationInput[];
  readonly justifications: readonly JustificationInput[];
  readonly reason: string | null;
  readonly marks: readonly KnownMark[];
  readonly reasonRequired: boolean;
}): RequestProblem[] {
  const problems: RequestProblem[] = [];
  if (input.operations.length === 0 && input.justifications.length === 0) problems.push({ rule: 'empty_request', path: ['operations'] });
  if (input.operations.length > MAX_OPERATIONS) problems.push({ rule: 'too_many_operations', path: ['operations'] });
  if (input.justifications.length > MAX_JUSTIFICATIONS) problems.push({ rule: 'too_many_justifications', path: ['justifications'] });
  if (input.reasonRequired && input.reason === null) problems.push({ rule: 'reason_required', path: ['reason'] });

  const known = new Set(input.marks.map(mark => mark.journalId));
  const targeted = new Set<string>();
  const earliest = LocalDate.addDays(input.day, -INCLUDE_WINDOW_DAYS);
  const latest = LocalDate.addDays(input.day, INCLUDE_WINDOW_DAYS + 1);

  input.operations.forEach((operation, index) => {
    const path = (field: string) => ['operations', index, field];
    if (operation.kind === 'include') {
      if (!operation.instant) problems.push({ rule: 'instant_required', path: path('instant') });
      if (!operation.timeZone) problems.push({ rule: 'zone_required', path: path('timeZone') });
      if (!operation.reasonCode) problems.push({ rule: 'reason_code_required', path: path('reasonCode') });
      if (operation.targetJournalId) problems.push({ rule: 'include_names_no_punch', path: path('targetJournalId') });
      if (operation.instant && operation.timeZone) {
        const local = Instant.inZone(operation.instant, operation.timeZone).date;
        if (local < earliest || local >= latest) problems.push({ rule: 'include_outside_day', path: path('instant') });
      }
      return;
    }
    if (!operation.targetJournalId) {
      problems.push({ rule: 'punch_required', path: path('targetJournalId') });
      return;
    }
    if (!known.has(operation.targetJournalId)) problems.push({ rule: 'unknown_punch', path: path('targetJournalId') });
    if (targeted.has(operation.targetJournalId)) problems.push({ rule: 'punch_named_twice', path: path('targetJournalId') });
    targeted.add(operation.targetJournalId);
    if (operation.instant) problems.push({ rule: 'no_new_instant', path: path('instant') });
    if (operation.kind === 'disregard') {
      if (!operation.reasonCode && input.reason === null) problems.push({ rule: 'disregard_reason_required', path: path('reasonCode') });
      return;
    }
    if (!operation.direction && !operation.pairDay) problems.push({ rule: 'pair_hint_required', path: path('direction') });
    if (operation.pairDay && (operation.pairDay < LocalDate.addDays(input.day, -1) || operation.pairDay > LocalDate.addDays(input.day, 1))) {
      problems.push({ rule: 'pair_day_far', path: path('pairDay') });
    }
  });

  input.justifications.forEach((justification, index) => {
    if (!justification.reasonCode) problems.push({ rule: 'reason_code_required', path: ['justifications', index, 'reasonCode'] });
    if (justification.seconds !== undefined && justification.seconds !== null && (!Number.isInteger(justification.seconds) || justification.seconds <= 0 || justification.seconds > 86400)) {
      problems.push({ rule: 'seconds_out_of_range', path: ['justifications', index, 'seconds'] });
    }
    if ((justification.evidenceDocumentIds?.length ?? 0) > MAX_EVIDENCE) problems.push({ rule: 'too_much_evidence', path: ['justifications', index, 'evidenceDocumentIds'] });
  });
  return problems;
}

/** Whether a request still waits for something (a draft, a decision, a new revision). */
export function isOpen(state: TreatmentState): boolean {
  return state === 'draft' || state === 'requested' || state === 'approved' || state === 'needs_revision';
}

/** Whether a request blocks the closing of its Time Sheet. */
export function blocksClosing(state: TreatmentState): boolean {
  return state === 'requested' || state === 'needs_revision' || state === 'approved';
}

/**
 * How a request proceeds once submitted: applied at once (HR, nothing an inspector attacks), or
 * through an Approval Case (the worker's to the line manager, the manager's to a time specialist,
 * HR's `disregard` of an original to a second holder).
 */
export function submissionPath(origin: TreatmentOrigin, operations: readonly Pick<OperationInput, 'kind'>[]): 'apply' | 'approval' {
  if (origin !== 'hr') return 'approval';
  return operations.some(operation => operation.kind === 'disregard') ? 'approval' : 'apply';
}

/** The canonical text of a day's inputs, hashed into the request's basis fingerprint. */
export function basisText(input: { readonly marks: readonly KnownMark[]; readonly appliedOperationIds: readonly string[]; readonly declaredIds: readonly string[] }): string {
  const marks = [...input.marks].map(mark => mark.journalId).sort();
  const operations = [...input.appliedOperationIds].sort();
  const declared = [...input.declaredIds].sort();
  return `marks:${marks.join(',')}|operations:${operations.join(',')}|declared:${declared.join(',')}`;
}
