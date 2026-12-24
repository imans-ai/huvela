/**
 * Ports declared by operation group `findings` of the `payroll` area. Re-exported by the area's
 * `ports.ts`.
 *
 * The check registry: a Payroll Finding comes from a registered check with a phase, a severity,
 * whether it may be waived, and `evaluate`, which returns findings with stable keys and a
 * fingerprint of the facts each is about (a waiver lapses when the fingerprint changes). Findings
 * are computed when read; the approval stores the whole list. The `payroll` area registers its own
 * checks from its composition file; other modules register theirs the same way.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { PayElementView } from '../../pay';
import type { Readiness } from '../inputs/ports';
import type { RunView } from '../runs/store';

export const FINDING_PHASES = ['before_handoff', 'on_result'] as const;
export type FindingPhase = (typeof FINDING_PHASES)[number];
export type FindingSeverity = 'block' | 'warn';

/** What a check is given: the run, its latest set's content (raw rows, no access projection), and context. */
export interface FindingContext {
  readonly run: RunView;
  readonly population: readonly { readonly relationshipId: Id; readonly personId: Id }[];
  readonly facts: readonly { readonly id: Id; readonly relationshipId: Id; readonly personId: Id; readonly source: string; readonly factType: string; readonly qualifier: string; readonly segmentFrom: LocalDate | null; readonly segmentTo: LocalDate | null; readonly valueCurrency: string | null; readonly detail: Readonly<Record<string, unknown>> }[];
  readonly lines: readonly { readonly id: Id; readonly relationshipId: Id; readonly personId: Id; readonly elementId: Id; readonly source: string; readonly entryId: Id | null; readonly quantity: string | null; readonly valueAmount: string | null; readonly valueCurrency: string | null }[];
  readonly elements: ReadonlyMap<Id, PayElementView>;
  readonly classificationRequired: boolean;
  readonly processorCodes: ReadonlyMap<Id, string>;
  readonly readiness: ReadonlyMap<string, Readiness>;
  readonly unmapped: readonly { readonly relationshipId: Id; readonly personId: Id; readonly factType: string; readonly qualifier: string }[];
  readonly currency: string;
  /** The candidate's hash compared with a fresh pull, when the run is in review. */
  readonly changedSinceSubmission: readonly string[];
}

/** One finding as a check returns it. Params never carry an amount or a restricted fact. */
export interface FindingDraft {
  /** Stable within the run: `<check>:<relationship or scope>:<detail>`. */
  readonly key: string;
  readonly relationshipId?: Id | null;
  readonly personId?: Id | null;
  readonly params?: Readonly<Record<string, string | number>>;
  /** The facts it is about, hashed; a waiver lapses when it changes. */
  readonly fingerprint: string;
}

export interface FindingCheck {
  /** `<area>.<name>`: `payroll.base_pay_unknown`. */
  readonly id: string;
  readonly labelKey: string;
  readonly phase: FindingPhase;
  readonly severity: FindingSeverity;
  readonly waivable: boolean;
  /**
   * The finding reveals a restricted fact (a court order, a loan): a viewer without
   * `payroll_restricted` sees "restricted payroll review required" in its place, with no person and
   * no parameters.
   */
  readonly restrictedReview?: boolean;
  evaluate(ctx: OperationContext, input: FindingContext): Promise<readonly FindingDraft[]> | readonly FindingDraft[];
}

const checks = new Map<string, FindingCheck>();

/** Registers a check, from a composition file. Registering an id again replaces it. Returns the unregistration. */
export function registerFindingCheck(check: FindingCheck): () => void {
  checks.set(check.id, check);
  return () => {
    if (checks.get(check.id) === check) checks.delete(check.id);
  };
}

export const findingChecks = (): readonly FindingCheck[] => [...checks.values()];
