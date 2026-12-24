/**
 * The pure rules of Absence Formalities (ADR 0034): the states, what a change of the subject does
 * to the Formalities already stored, and timing at read time. Pure: imports only the pure kernel
 * modules.
 */
import { LocalDate } from '../../../../kernel/time';

export const FORMALITY_STATES = ['open', 'done', 'waived', 'not_applicable', 'needs_rework'] as const;
export type FormalityState = (typeof FORMALITY_STATES)[number];

/** How a done Formality was completed: by the area that owns the act, or recorded locally by HR with evidence. */
export const COMPLETION_MODES = ['authoritative', 'recorded_locally'] as const;
export type CompletionMode = (typeof COMPLETION_MODES)[number];

export const FORMALITY_SUBJECT_KINDS = ['absence', 'collective_absence'] as const;
export type FormalitySubjectKind = (typeof FORMALITY_SUBJECT_KINDS)[number];

/** Timing, computed when read (ADR 0012): never stored. */
export const FORMALITY_TIMINGS = ['no_deadline', 'upcoming', 'due_soon', 'overdue', 'closed'] as const;
export type FormalityTiming = (typeof FORMALITY_TIMINGS)[number];

/** Days before the due date from which an open Formality is "due soon". */
export const DUE_SOON_DAYS = 7;

/** A Formality can be completed or waived while it is open or needs rework. */
export const isActionable = (state: FormalityState): boolean => state === 'open' || state === 'needs_rework';

export function timingOf(input: { state: FormalityState; dueOn: LocalDate | null; today: LocalDate }): FormalityTiming {
  if (!isActionable(input.state)) return 'closed';
  if (input.dueOn === null) return 'no_deadline';
  if (input.dueOn < input.today) return 'overdue';
  if (LocalDate.daysBetween(input.today, input.dueOn) <= DUE_SOON_DAYS) return 'due_soon';
  return 'upcoming';
}

/** A stored Formality as the reconciliation needs it. */
export interface StoredFormality {
  readonly code: string;
  readonly state: FormalityState;
  readonly dueOn: LocalDate | null;
  readonly fingerprint: string | null;
}

/** A Formality the pack lists now, with its computed due date and, for a filing, the fingerprint of what would be reported. */
export interface WantedFormality {
  readonly code: string;
  readonly dueOn: LocalDate | null;
  readonly fingerprint: string | null;
}

export type FormalityChange
  = | { readonly action: 'open'; readonly code: string }
    | { readonly action: 'redate'; readonly code: string; readonly dueOn: LocalDate | null }
    | { readonly action: 'reopen'; readonly code: string; readonly previousFingerprint: string | null; readonly fingerprint: string | null }
    | { readonly action: 'not_applicable'; readonly code: string }
    | { readonly action: 'restore'; readonly code: string };

/**
 * What to do to the stored Formalities so they match what the pack lists after the subject changed
 * ("an amended absence reopens what it invalidates"):
 *
 * - a listed code with no row opens;
 * - an open row whose due date moved is redated;
 * - a done row whose fingerprint changed (a filing whose reported facts moved) needs rework;
 * - a row no longer listed and still open is not applicable; a done one stays as history;
 * - a row marked not applicable that is listed again opens again.
 */
export function reconcile(stored: readonly StoredFormality[], wanted: readonly WantedFormality[]): FormalityChange[] {
  const changes: FormalityChange[] = [];
  const byCode = new Map(stored.map(row => [row.code, row]));
  const listed = new Set(wanted.map(item => item.code));
  for (const item of wanted) {
    const row = byCode.get(item.code);
    if (!row) {
      changes.push({ action: 'open', code: item.code });
      continue;
    }
    if (row.state === 'not_applicable') {
      changes.push({ action: 'restore', code: item.code });
      continue;
    }
    if (row.state === 'done' && item.fingerprint !== null && row.fingerprint !== null && item.fingerprint !== row.fingerprint) {
      changes.push({ action: 'reopen', code: item.code, previousFingerprint: row.fingerprint, fingerprint: item.fingerprint });
      continue;
    }
    if (isActionable(row.state) && row.dueOn !== item.dueOn) changes.push({ action: 'redate', code: item.code, dueOn: item.dueOn });
  }
  for (const row of stored) {
    if (!listed.has(row.code) && isActionable(row.state)) changes.push({ action: 'not_applicable', code: row.code });
  }
  return changes;
}
