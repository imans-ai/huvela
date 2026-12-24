/**
 * The `generic` Country Pack's implementation of the rules module's `rules.agreements` port, for
 * countries without a pack: an agreement is recorded and proposed from its scope alone; its clauses
 * resolve through the generic precedence (customer sources only). Registered from the rules
 * module's composition file.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AgreementRules, agreementsPort } from '../../../kernel/rules/ports';
import { generic } from '../pack';
import { GENERIC_INSTRUMENTS, genericCheckTerm, genericPropose } from './domain/agreements';

const rules: AgreementRules = {
  instruments: GENERIC_INSTRUMENTS,
  checkTerm: genericCheckTerm,
  propose: genericPropose,
};

export const genericAgreements = implementPort(generic, agreementsPort, rules);
