/**
 * The vocabulary and the rules of the Hiring Case (ADR 0081), as pure functions.
 *
 * - A **Hiring Case** goes `drafting` (opened for a Person whose draft relationship HR has not
 *   written yet) → `collecting` → `in_review` (everything asked of the hire was sent) → `ready`
 *   (nothing blocks the confirmation) → `formalized` (the relationship is confirmed), or
 *   `cancelled` at any point before formalization.
 * - A **Collection Section** goes `needed` → `submitted` → `accepted` or `returned` (with a reason,
 *   back to the hire). A section the owner already holds, accepted and valid, is `on_file`: it is
 *   not asked again.
 * - The hire sees four states: their action, under review, accepted, waiting on the employer.
 * - **Cleared to Start** is `cleared` only when no reason stands; an unknown answer is a reason
 *   (unknown evidence is never cleared).
 */

export const CASE_STATES = ['drafting', 'collecting', 'in_review', 'ready', 'formalized', 'cancelled'] as const;
export type CaseState = (typeof CASE_STATES)[number];

/** Where a case came from: HR, an accepted offer, a rehire, a conversion of another kind. */
export const CASE_SOURCES = ['manual', 'offer', 'rehire', 'conversion'] as const;
export type CaseSource = (typeof CASE_SOURCES)[number];

export const SECTION_STATES = ['needed', 'on_file', 'submitted', 'returned', 'accepted'] as const;
export type SectionState = (typeof SECTION_STATES)[number];

export const SECTION_OUTCOMES = ['accept', 'return'] as const;
export type SectionOutcome = (typeof SECTION_OUTCOMES)[number];

/** Who sent a section: the hire, or HR entering it for them (assisted entry). */
export const ENTRY_KINDS = ['subject', 'staff'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** A document of the Hiring Document Kit. */
export const KIT_STATES = ['pending', 'complete', 'superseded', 'void'] as const;
export type KitState = (typeof KIT_STATES)[number];

/** How a kit document was signed: in the app by the hire, or on paper, recorded by HR. */
export const SIGNING_METHODS = ['in_app', 'on_paper'] as const;
export type SigningMethod = (typeof SIGNING_METHODS)[number];

/** The four states the hire reads. */
export const PARTICIPANT_STATES = ['your_action', 'under_review', 'accepted', 'waiting_on_employer'] as const;
export type ParticipantState = (typeof PARTICIPANT_STATES)[number];

export const CLEARANCE_STATES = ['cleared', 'not_cleared'] as const;
export type ClearanceState = (typeof CLEARANCE_STATES)[number];

/** What occupational health answers about the admission exam (ADR 0083: equipment never gates it). */
export const EXAM_STATES = ['fit', 'not_fit', 'pending', 'not_required', 'unknown'] as const;
export type ExamState = (typeof EXAM_STATES)[number];

/** What a reason for not being Cleared to Start is about; a manager is told none of them. */
export const CLEARANCE_TOPICS = ['formalization', 'contract', 'exam', 'filing', 'schedule', 'other'] as const;
export type ClearanceTopic = (typeof CLEARANCE_TOPICS)[number];

/** The states in which the case still takes data and reviews. */
export const OPEN_STATES: readonly CaseState[] = ['collecting', 'in_review', 'ready'];

export const isOpen = (state: CaseState): boolean => OPEN_STATES.includes(state);

/** A section's state counts as done for readiness: accepted, or already on file. */
export const sectionDone = (state: SectionState): boolean => state === 'accepted' || state === 'on_file';

/**
 * The state of an open case from its sections and whether the confirmation is still blocked
 * elsewhere (a document requirement, a finding of another area).
 */
export function openStateOf(input: { readonly sections: readonly SectionState[]; readonly confirmationBlocked: boolean }): Extract<CaseState, 'collecting' | 'in_review' | 'ready'> {
  if (input.sections.every(sectionDone) && !input.confirmationBlocked) return 'ready';
  if (input.sections.every(state => state === 'submitted' || sectionDone(state))) return 'in_review';
  return 'collecting';
}

/** Why a section cannot be sent in its state, or `null`. */
export function submitProblem(state: SectionState): string | null {
  return state === 'accepted' ? 'section_accepted' : null;
}

/** Why a review cannot be recorded, or `null`: only a sent section is reviewed; one on file may be confirmed. */
export function reviewProblem(state: SectionState, outcome: SectionOutcome, reason: string | null): string | null {
  if (outcome === 'return' && (reason === null || reason.trim() === '')) return 'return_reason_required';
  if (state === 'submitted') return null;
  if (state === 'on_file' && outcome === 'accept') return null;
  if (state === 'accepted') return 'section_accepted';
  return 'section_not_submitted';
}

/** What the hire reads for a section. */
export function participantStateOf(state: SectionState): ParticipantState {
  if (state === 'needed' || state === 'returned') return 'your_action';
  if (state === 'submitted') return 'under_review';
  return 'accepted';
}

/** One reason a relationship is not Cleared to Start. */
export interface ClearanceReason {
  readonly code: string;
  readonly topic: ClearanceTopic;
  readonly labelKey: string;
}

export function clearanceOf(reasons: readonly ClearanceReason[]): ClearanceState {
  return reasons.length === 0 ? 'cleared' : 'not_cleared';
}

/** The reason an exam answer gives, or `null` when it clears. */
export function examReason(state: ExamState): ClearanceReason | null {
  if (state === 'fit' || state === 'not_required') return null;
  return { code: `exam_${state}`, topic: 'exam', labelKey: `huvela.journeys.hiring.clearance.reasons.exam_${state}` };
}

/** One field a section asks, as the shape check reads it. */
export interface FieldShape {
  readonly key: string;
  readonly type: 'text' | 'email' | 'phone' | 'date' | 'country' | 'choice';
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly max?: number;
}

const SHAPES: Readonly<Record<FieldShape['type'], RegExp | null>> = {
  text: null,
  choice: null,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  phone: /^\+?[\d\s().-]{6,}$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  country: /^[A-Za-z]{2}$/,
};

/**
 * The values of a section as sent, trimmed, with empty text read as nothing, and the first
 * problem: a missing required field, an unknown field, a value of the wrong shape, an unknown
 * choice or one too long. The owner checks the content again when the section is accepted.
 */
export function shapeValues(fields: readonly FieldShape[], values: Readonly<Record<string, unknown>>): { readonly values: Record<string, string | null>; readonly problem: { readonly field: string; readonly rule: string } | null } {
  const out: Record<string, string | null> = {};
  for (const key of Object.keys(values)) {
    if (!fields.some(field => field.key === key)) return { values: out, problem: { field: key, rule: 'field_unknown' } };
  }
  for (const field of fields) {
    const raw = values[field.key];
    if (raw !== undefined && raw !== null && typeof raw !== 'string') return { values: out, problem: { field: field.key, rule: 'field_shape' } };
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text === '') {
      if (field.required) return { values: out, problem: { field: field.key, rule: 'field_required' } };
      out[field.key] = null;
      continue;
    }
    if (text.length > (field.max ?? 300)) return { values: out, problem: { field: field.key, rule: 'field_too_long' } };
    const shape = SHAPES[field.type];
    if (shape && !shape.test(text)) return { values: out, problem: { field: field.key, rule: 'field_shape' } };
    if (field.type === 'choice' && !(field.options ?? []).includes(text)) return { values: out, problem: { field: field.key, rule: 'field_choice' } };
    out[field.key] = field.type === 'country' ? text.toUpperCase() : text;
  }
  return { values: out, problem: null };
}
