/**
 * The states and codes of a vacation programming: pure lists, so the schema, the commands and the
 * screens agree on them.
 *
 * A programming is one placement of periods on one lot, through one of two doors:
 *
 * - `proposal`: the worker (or a manager on their behalf) proposes; the line manager decides
 *   through the Request Type `time_off.vacation_proposal`. `draft → pending → returned | approved |
 *   rejected | withdrawn`. An approved proposal with nothing left to decide is confirmed in the
 *   deciding transaction; otherwise it waits on HR's "to program" list (`awaiting_programming`).
 * - `employer`: a holder of `huvela.time_off.program` places the periods (`programVacation`); there
 *   is no Approval Case.
 *
 * Either way a programming that needs the worker's Acceptance (a split, selling days, short notice)
 * is `awaiting_acceptance` until it exists; then `confirmed`, when the Absences are written, the
 * cash-out is posted and the notice issued. A confirmed programming is changed only by cancelling
 * it (`cancelled`) and programming again: the notice is an immutable Document.
 */
export const DOORS = ['proposal', 'employer'] as const;
export type Door = (typeof DOORS)[number];

export const PROGRAMMING_STATES = [
  'draft',
  'pending',
  'returned',
  'awaiting_programming',
  'awaiting_acceptance',
  'confirmed',
  'rejected',
  'withdrawn',
  'cancelled',
] as const;
export type ProgrammingState = (typeof PROGRAMMING_STATES)[number];

/** States in which the programming still holds its days on the lot. */
export const HOLDING_STATES: readonly ProgrammingState[] = ['pending', 'returned', 'awaiting_programming', 'awaiting_acceptance', 'confirmed'];

/** States in which nothing more can happen. */
export const FINAL_STATES: readonly ProgrammingState[] = ['rejected', 'withdrawn', 'cancelled'];

export const EXCEPTION_LEVELS = ['exception', 'needs_review'] as const;
export type ExceptionLevel = (typeof EXCEPTION_LEVELS)[number];

export const ELECTION_STATES = ['requested', 'withdrawn'] as const;
export type ElectionState = (typeof ELECTION_STATES)[number];

/** The vacation-at-risk buckets. */
export const RISK_BUCKETS = ['to_program', 'notice_due', 'expiring', 'overdue', 'cash_out_window_open'] as const;
export type RiskBucket = (typeof RISK_BUCKETS)[number];
