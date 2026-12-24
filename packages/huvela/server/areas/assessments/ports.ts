/**
 * Ports the `assessments` area declares (ADR 0133). Country Packs and other modules' composition
 * files import this file.
 *
 * - `assessments.applicationRules`, a Country Pack port: `classificationsRequired()` says whether an
 *   instrument needs a recorded classification before it is applied to someone employed in the
 *   pack's countries, which statuses a professional may record and which need a reference;
 *   `checkApplication(facts)` refuses an Application the country's rules do not allow. Brazil
 *   requires a classification (`psychological_test | not_psychological_test | unclassified`),
 *   refuses an unclassified instrument, and for a psychological test needs a SATEPSI reference, a
 *   named professional with a recorded council registration, the Feedback Session and an authorised
 *   mode. The `generic` pack requires nothing. The international core keeps the development-only
 *   rule, the fixed statements and the licence check for every country.
 */
import { definePort } from '../../kernel/country';
import type { AdministrationMode, FeedbackRule } from './schema';

/** The status of an instrument nobody has classified; refused wherever a classification is required. */
export const UNCLASSIFIED = 'unclassified';

/** What a country asks of an instrument's classification. */
export interface ClassificationRule {
  /** The statuses a registered professional may record, `unclassified` among them. */
  readonly statuses: readonly string[];
  /** The statuses that are recorded only with a reference (the SATEPSI opinion, the Organization's own). */
  readonly referenceRequired: readonly string[];
}

/** The facts of one Application, as the pack checks them. */
export interface ApplicationFacts {
  /** The instrument's latest classification in the pack's country, or none. */
  readonly classification: {
    readonly status: string;
    readonly reference: string | null;
    readonly authorisedModes: readonly AdministrationMode[];
  } | null;
  /** The professional named on the Application, with their registration, or none. */
  readonly professional: {
    readonly council: string;
    readonly region: string;
    readonly number: string;
    readonly verifiedOn: string;
  } | null;
  readonly mode: AdministrationMode;
  readonly feedback: FeedbackRule;
}

export type ApplicationRefusal
  = | 'unclassified'
    | 'reference_required'
    | 'professional_required'
    | 'mode_not_authorised'
    | 'feedback_required';

export type ApplicationCheck
  = | { readonly allowed: true }
    | { readonly allowed: false; readonly reason: ApplicationRefusal };

export interface ApplicationRules {
  /** `null`: no classification is asked in this country. */
  classificationsRequired(): ClassificationRule | null;
  checkApplication(facts: ApplicationFacts): ApplicationCheck;
}

export const applicationRulesPort = definePort<ApplicationRules>({
  name: 'assessments.applicationRules',
  statutory: false,
  labelKey: 'huvela.assessments.pack.application_rules',
});
