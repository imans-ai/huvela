/**
 * The response types of the `formalities` group's routes, mirrored for the client, and display
 * helpers.
 */
export type FormalityState = 'open' | 'done' | 'waived' | 'not_applicable' | 'needs_rework';
export type FormalityTiming = 'no_deadline' | 'upcoming' | 'due_soon' | 'overdue' | 'closed';
export type FormalityKind = 'document' | 'acceptance' | 'payment' | 'filing' | 'exam' | 'decision' | 'communication';
export type FormalityResponsible = 'hr' | 'payroll' | 'obligations' | 'occupational_health' | 'worker' | 'manager';

export interface Formality {
  readonly id: string;
  readonly absenceId: string | null;
  readonly collectiveAbsenceId: string | null;
  readonly personId: string | null;
  readonly code: string | null;
  readonly kind: FormalityKind;
  readonly responsible: FormalityResponsible;
  readonly dueOn: string | null;
  readonly dueExplanation: { readonly rule: string; readonly anchorDate: string | null; readonly calendarVersions: readonly string[] };
  readonly state: FormalityState;
  readonly timing: FormalityTiming;
  readonly completion: 'authoritative' | 'recorded_locally' | null;
  readonly evidenceReference: string | null;
  readonly hasEvidenceDocument: boolean;
  readonly note: string | null;
  readonly completedBy: string | null;
  readonly completedAt: string | null;
  readonly version: number;
}

export interface FormalityWorkItem extends Formality {
  readonly personName: string;
}

export interface FormalityWorklist {
  readonly items: readonly FormalityWorkItem[];
  readonly overdue: number;
  readonly dueSoon: number;
}

export function timingColor(timing: FormalityTiming): 'error' | 'warning' | 'neutral' | 'success' {
  if (timing === 'overdue') return 'error';
  if (timing === 'due_soon') return 'warning';
  if (timing === 'closed') return 'success';
  return 'neutral';
}

/** The title key of a step: its code, or "a step" when the reader may not see what it reveals. */
export const formalityTitleKey = (formality: Pick<Formality, 'code'>): string =>
  (formality.code ? `huvela.time_off.formalities.codes.${formality.code}` : 'huvela.time_off.formalities.restricted');
