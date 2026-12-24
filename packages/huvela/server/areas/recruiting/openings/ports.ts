/**
 * Ports declared by operation group `openings` of the `recruiting` area. Re-exported by the area's
 * `ports.ts`; the Country Packs and other modules' composition files import it.
 *
 * - `recruiting.competencies`: the competency catalogue, answered by `competencies` from the
 *   composition root. A Selection Criterion may refer to one; the reference is snapshotted (id,
 *   label, version). Absent: criteria are free text and a reference is refused.
 * - `recruiting.selectionRules`, a Country Pack port: `validateRequirements(criteria)` returns
 *   findings with a severity; `block` refuses the criteria, `warn` is shown. Brazil blocks a
 *   requirement of more than six months of experience in the same activity (CLT art. 442-A); the
 *   `generic` pack finds nothing. The port also gives the publication checklist
 *   (`publicationChecklist`).
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { CriterionKind } from './domain/model';

/** A competency as a criterion stores it. */
export interface CompetencyReference {
  readonly id: Id;
  readonly label: string;
  readonly version: string;
}

export interface CompetenciesPort {
  /** Every competency a criterion may refer to, by label. */
  list(ctx: OperationContext): Promise<readonly CompetencyReference[]>;
}

let competencies: CompetenciesPort | null = null;

/** Registers the competency catalogue; called once from the composition root. Returns the unregistration, for tests. */
export function registerCompetencies(port: CompetenciesPort): () => void {
  competencies = port;
  return () => {
    if (competencies === port) competencies = null;
  };
}

/** The competencies a criterion may refer to, or `null` when no catalogue answers (criteria are then free text). */
export async function competencyCatalogue(ctx: OperationContext): Promise<readonly CompetencyReference[] | null> {
  return competencies ? competencies.list(ctx) : null;
}

/** A criterion as the pack checks it. */
export interface CriterionFacts {
  readonly name: string;
  readonly kind: CriterionKind;
  readonly monthsInActivity: number | null;
}

export interface RequirementFinding {
  /** The criterion's position in the list checked. */
  readonly index: number;
  readonly severity: 'block' | 'warn';
  /** A code of the pack's own copy (`huvela.recruiting.openings.findings.<code>`). */
  readonly code: string;
  /** The law the finding comes from, as the pack cites it. */
  readonly legalReference: string | null;
}

export interface SelectionRules {
  readonly requiresInstrumentClassification?: boolean;
  validateRequirements(criteria: readonly CriterionFacts[]): readonly RequirementFinding[];
  readonly publicationChecklist: PublicationChecklistDefinition;
}

/** Shared by Posting, application form and Interview Kit publication. */
export interface PublicationChecklistDefinition {
  readonly checklistVersion: string;
  readonly status: 'general' | 'specialist_validation_pending';
  readonly itemKeys: readonly string[];
}

export const basicPublicationItems = ['huvela.recruiting.publication.job_related', 'huvela.recruiting.publication.necessary_data'] as const;

export interface PublicationChecklist {
  readonly version: string;
  readonly items: readonly { readonly code: string; readonly reference: string | null }[];
}

export type InternalEligibility
  = | { readonly status: 'eligible' | 'hidden' }
    | { readonly status: 'not_eligible'; readonly reason: string; readonly exceptionPath: string };

export interface InternalEligibilityPort {
  check(ctx: OperationContext, input: { personId: Id; openingId: Id; postingVersionId: Id; relationshipIds: readonly Id[] }): Promise<InternalEligibility>;
}

let eligibility: InternalEligibilityPort | undefined;

export function registerInternalEligibility(port: InternalEligibilityPort): () => void {
  const previous = eligibility;
  eligibility = port;
  return () => {
    if (eligibility === port) eligibility = previous;
  };
}

export async function checkInternalEligibility(ctx: OperationContext, input: Parameters<InternalEligibilityPort['check']>[1]): Promise<InternalEligibility> {
  return eligibility ? eligibility.check(ctx, input) : { status: 'eligible' };
}

export const selectionRulesPort = definePort<SelectionRules>({
  name: 'recruiting.selectionRules',
  statutory: false,
  labelKey: 'huvela.recruiting.openings.pack.selection_rules',
});
