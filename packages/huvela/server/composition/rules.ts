/**
 * Composition registration of the `rules` kernel module: its subject kinds and candidate sources,
 * then the `br` Statutory Dataset `rules.examples` and the packs' `agreements` parts (instruments,
 * term limits, applicability proposers), and the people events after which applicability is asked
 * again. The Rule Parameters and the packs' bindings of them are registered by the modules that
 * declare them (`worktime`). Run once at boot by the composition root, after the country module.
 */
import { registerDataset, registerPortImplementation } from '../kernel/country';
import { subscribe } from '../kernel/outbox';
import { dismissalProtection, movementApplied, reconsiderRelationship, registerRuleParameter, registerRules, relationshipConfirmed } from '../kernel/rules';
import { brAgreements } from '../packs/br/agreements';
import { brRulesExamples } from '../packs/br/rules';
import { genericAgreements } from '../packs/generic/agreements';

export function register(): void {
  registerRules();
  registerRuleParameter(dismissalProtection);
  registerDataset(brRulesExamples);
  registerPortImplementation(brAgreements, genericAgreements);
  subscribe(movementApplied, {
    name: 'rules.agreementsAfterMovement',
    handle: async (ctx, event) => {
      await reconsiderRelationship(ctx, { relationshipId: event.data.relationshipId, effectiveDate: event.data.effectiveDate });
    },
  });
  subscribe(relationshipConfirmed, {
    name: 'rules.agreementsAfterConfirmation',
    handle: async (ctx, event) => {
      await reconsiderRelationship(ctx, { relationshipId: event.data.relationshipId, effectiveDate: event.data.startDate });
    },
  });
}
