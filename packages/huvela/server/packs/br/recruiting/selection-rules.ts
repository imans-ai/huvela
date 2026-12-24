/**
 * The Brazil Country Pack's implementation of the `recruiting.selectionRules` port. Not legal
 * advice; the rule awaits a labour specialist ("Needs specialist validation": the six-month
 * experience rule and its article).
 *
 * - `validateRequirements`: CLT art. 442-A (Lei 11.644/2008) bars requiring proof of more than six
 *   months of experience in the same kind of activity for hiring, so a requirement stating more is
 *   blocked.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type CriterionFacts, type RequirementFinding, type SelectionRules, basicPublicationItems, selectionRulesPort } from '../../../areas/recruiting/ports';
import { br } from '../pack';

/** The most months of experience in the same activity a requirement may ask for (CLT art. 442-A). */
const MAX_MONTHS_IN_ACTIVITY = 6;

function validateRequirements(criteria: readonly CriterionFacts[]): RequirementFinding[] {
  return criteria.flatMap((criterion, index) => (
    criterion.kind === 'requirement' && criterion.monthsInActivity !== null && criterion.monthsInActivity > MAX_MONTHS_IN_ACTIVITY
      ? [{ index, severity: 'block' as const, code: 'experience_over_six_months', legalReference: 'CLT, art. 442-A' }]
      : []
  ));
}

const rules: SelectionRules = {
  // Lei 4.119/1962, art. 13 §1, and CFP Resolução 31/2022.
  requiresInstrumentClassification: true,
  validateRequirements,
  // The Brazil-specific text waits for specialist validation. This is an interim
  // operational check, not guidance on the scope of Lei 9.029/1995 or CLT art. 442-A.
  publicationChecklist: { checklistVersion: 'br-interim-1', status: 'specialist_validation_pending', itemKeys: basicPublicationItems },
};

/** The six-month limit on experience in the same activity. */
export const brSelectionRules = implementPort(br, selectionRulesPort, rules, {
  notes: ['huvela.recruiting.openings.pack.br_notes'],
});
