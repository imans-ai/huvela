/**
 * Ports declared by operation group `formalities` of the `time-off` area (ADR 0034). Re-exported by
 * the area's `ports.ts`, the file Country Packs import.
 *
 * - The Country Pack port `time-off.formalities` (`formalitiesPort`): the steps an Absence or a
 *   Collective Absence requires, each with its kind, how its due date is counted and who is
 *   responsible. The `generic` pack implements none, so an Organization on it has no Formalities.
 * - The completer registry: the area that owns an act (payroll for a payment, the obligations area
 *   for a filing, occupational health for an exam, time off itself for the vacation notice)
 *   registers a completer for a Formality code from its composition file, and completes the
 *   Formality authoritatively through `completeFormalityAuthoritatively`. A code with no completer
 *   is completed locally by HR, with evidence, and stays distinguishable from an authoritative
 *   completion.
 */
import { definePort } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { DueAnchor, FormalityKind, FormalityResponsible } from './domain/vocabulary';

export { DUE_ANCHORS, FORMALITY_KINDS, FORMALITY_RESPONSIBLES } from './domain/vocabulary';
export type { DueAnchor, FormalityKind, FormalityResponsible } from './domain/vocabulary';

/**
 * How a Formality's due date is counted: `days` from the anchor (negative before it), in calendar
 * or business days of the subject's calendar, optionally rolled back to the previous business day.
 * `none`: no legal deadline (the Formality is open until done, never overdue).
 */
export type DueRule
  = | { readonly kind: 'none' }
    | { readonly kind: 'offset'; readonly anchor: DueAnchor; readonly days: number; readonly unit: 'calendar' | 'business'; readonly roll: 'none' | 'previous_business_day' };

/** One step the pack lists for a subject. */
export interface FormalitySpec {
  /** The pack's code, stable across releases (`benefit_request`, `return_exam`, `leave_filing`). */
  readonly code: string;
  readonly kind: FormalityKind;
  readonly due: DueRule;
  readonly responsible: FormalityResponsible;
  /** The step reveals a health fact by its existence (a benefit request, a return exam): read under `health_occupational`. */
  readonly sensitive: boolean;
  /** Copy key of the step's legal source, shown in its explanation. */
  readonly sourceKey: string;
}

/** What the pack is told about the subject of the Formalities. */
export type FormalitySubject
  = | {
    readonly kind: 'absence';
    readonly absenceId: Id;
    readonly category: string;
    readonly typeCode: string;
    readonly startsOn: LocalDate;
    readonly endsOn: LocalDate | null;
    readonly returnOn: LocalDate | null;
    /** The first day a benefit is due, from the pack's split; `null` when the absence stays inside the employer-paid days. */
    readonly benefitFrom: LocalDate | null;
    readonly returnExamRequired: boolean;
    /** At least one reportable stretch is `required` or `needs_review`. */
    readonly reportable: boolean;
  }
  | {
    readonly kind: 'collective_absence';
    readonly collectiveAbsenceId: Id;
    readonly startsOn: LocalDate;
    readonly endsOn: LocalDate;
  };

export interface FormalitiesPort {
  formalities(subject: FormalitySubject): readonly FormalitySpec[];
}

export const formalitiesPort = definePort<FormalitiesPort>({
  name: 'time-off.formalities',
  statutory: true,
  labelKey: 'huvela.time_off.formalities.ports.formalities',
});

// ---------------------------------------------------------------------------------------------
// Completers

/** An area's completer of a Formality code: says which module owns the act, for the screens. */
export interface FormalityCompleter {
  readonly code: string;
  /** The owning module (`payroll`, `obligations`, `occupational-health`, `time-off`). */
  readonly module: string;
  /** Copy key of where the act is done in Huvela, shown instead of "record locally". */
  readonly labelKey: string;
}

const completers = new Map<string, FormalityCompleter>();

/**
 * Registers the completer of a Formality code from the owning area's composition file; the area
 * completes it with `completeFormalityAuthoritatively`. One completer per code. Returns the
 * unregistration, for tests.
 */
export function registerFormalityCompleter(completer: FormalityCompleter): () => void {
  const existing = completers.get(completer.code);
  if (existing && existing.module !== completer.module) throw new TypeError(`Formality ${completer.code} already has a completer in ${existing.module}`);
  completers.set(completer.code, completer);
  return () => {
    if (completers.get(completer.code) === completer) completers.delete(completer.code);
  };
}

/** The completer of a code, or `null` while no area owns the act in Huvela. */
export function formalityCompleter(code: string): FormalityCompleter | null {
  return completers.get(code) ?? null;
}
