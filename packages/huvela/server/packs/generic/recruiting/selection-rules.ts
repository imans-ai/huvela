/**
 * The `generic` Country Pack's implementation of the `recruiting.selectionRules` port. The
 * `generic` pack answers what the log's "International core" says: no country rule is supplied, so
 * requirements raise no finding.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type SelectionRules, basicPublicationItems, selectionRulesPort } from '../../../areas/recruiting/ports';
import { generic } from '../pack';

const rules: SelectionRules = {
  validateRequirements: () => [],
  publicationChecklist: { checklistVersion: 'generic-1', status: 'general', itemKeys: basicPublicationItems },
};

/** No country rule on requirements. */
export const genericSelectionRules = implementPort(generic, selectionRulesPort, rules);
