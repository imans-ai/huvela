/**
 * The closed vocabulary of recruiting's configuration and the pure checks over it: the stage kinds
 * of a pipeline, what makes a pipeline valid, and the close reasons' outcomes and classes. Shared
 * by Pipeline Templates and an Opening's own stages.
 */

/** The stage kinds, in code; an Organization names and orders its stages over them. */
export const STAGE_KINDS = ['sourcing', 'application', 'screening', 'assessment', 'interview', 'decision', 'offer'] as const;
export type StageKind = (typeof STAGE_KINDS)[number];

/** How a Candidacy closes. */
export const CLOSE_OUTCOMES = ['hired', 'rejected', 'withdrawn'] as const;
export type CloseOutcome = (typeof CLOSE_OUTCOMES)[number];

/** Whom a close reason is about: the person and the requirements, the process, or the candidate's own choice. */
export const REASON_CLASSES = ['person', 'process', 'candidate'] as const;
export type ReasonClass = (typeof REASON_CLASSES)[number];

/** Whether a requisition needs an Approval Case. */
export const REQUISITION_APPROVAL = ['required', 'not_required'] as const;
export type RequisitionApproval = (typeof REQUISITION_APPROVAL)[number];

/** The most stages one pipeline holds. */
export const MAX_STAGES = 20;

/** A stage as a pipeline lists it, in order. */
export interface StageLine {
  readonly kind: StageKind;
  readonly name: string;
}

/** Why a pipeline is refused, and the stage it is about when there is one. */
export interface StageProblem {
  readonly rule:
    | 'stages_too_few'
    | 'stages_too_many'
    | 'stage_name_required'
    | 'stage_name_repeated'
    | 'application_stage_count'
    | 'offer_stage_count'
    | 'offer_not_last'
    | 'sourcing_not_first';
  readonly index: number | null;
}

/**
 * The first problem of a pipeline, or `null` when it is valid: exactly one `application` stage
 * (where an application lands) and one `offer` stage, the last; `sourcing`, when present, only
 * first; every stage named, no name twice; between two and twenty stages.
 */
export function stageProblem(stages: readonly StageLine[]): StageProblem | null {
  if (stages.length < 2) return { rule: 'stages_too_few', index: null };
  if (stages.length > MAX_STAGES) return { rule: 'stages_too_many', index: null };
  const names = new Set<string>();
  for (const [index, stage] of stages.entries()) {
    const name = stage.name.trim().toLocaleLowerCase();
    if (name === '') return { rule: 'stage_name_required', index };
    if (names.has(name)) return { rule: 'stage_name_repeated', index };
    names.add(name);
    if (stage.kind === 'sourcing' && index !== 0) return { rule: 'sourcing_not_first', index };
  }
  const indexesOf = (kind: StageKind) => stages.flatMap((stage, index) => (stage.kind === kind ? [index] : []));
  const applications = indexesOf('application');
  if (applications.length !== 1) return { rule: 'application_stage_count', index: applications[1] ?? null };
  const offers = indexesOf('offer');
  if (offers.length !== 1) return { rule: 'offer_stage_count', index: offers[1] ?? null };
  if (offers[0] !== stages.length - 1) return { rule: 'offer_not_last', index: offers[0] ?? null };
  return null;
}

/**
 * Whether a close reason's outcome fits its class: a reason about the person or the requirements
 * rejects, the candidate's own reason withdraws ("offer declined" is `withdrawn` with a candidate
 * reason), and a process reason may close either way or record the hire.
 */
export function outcomeFitsClass(outcome: CloseOutcome, reasonClass: ReasonClass): boolean {
  if (reasonClass === 'person') return outcome === 'rejected';
  if (reasonClass === 'candidate') return outcome === 'withdrawn';
  return true;
}

/** The close reasons every Organization starts with; their names come from the locale files. */
export const STARTER_CLOSE_REASONS: readonly { readonly code: string; readonly outcome: CloseOutcome; readonly reasonClass: ReasonClass; readonly requiresNote: boolean }[] = [
  { code: 'requirements_not_met', outcome: 'rejected', reasonClass: 'person', requiresNote: false },
  { code: 'other_candidate_chosen', outcome: 'rejected', reasonClass: 'person', requiresNote: false },
  { code: 'opening_filled', outcome: 'rejected', reasonClass: 'process', requiresNote: false },
  { code: 'opening_cancelled', outcome: 'rejected', reasonClass: 'process', requiresNote: false },
  { code: 'hired', outcome: 'hired', reasonClass: 'process', requiresNote: false },
  { code: 'offer_declined', outcome: 'withdrawn', reasonClass: 'candidate', requiresNote: false },
  { code: 'accepted_other_job', outcome: 'withdrawn', reasonClass: 'candidate', requiresNote: false },
  { code: 'no_reply', outcome: 'withdrawn', reasonClass: 'candidate', requiresNote: false },
  { code: 'withdrew', outcome: 'withdrawn', reasonClass: 'candidate', requiresNote: true },
];
