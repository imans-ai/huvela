/**
 * The `br` Country Pack's implementation of the rules module's `rules.agreements` port: CCT and
 * ACT, the two-year limit on a term (CLT art. 614, §3º) and a first applicability proposer that
 * reads the Establishment and the declared category. Registered from the rules module's composition
 * file. `partial`: the proposer reads neither the economic activity nor the union's base nor
 * differentiated categories yet.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AgreementRules, agreementsPort } from '../../../kernel/rules/ports';
import { br } from '../pack';
import { BR_INSTRUMENTS, brCheckTerm, brPropose } from './domain/agreements';

const rules: AgreementRules = {
  instruments: BR_INSTRUMENTS,
  checkTerm: brCheckTerm,
  propose: brPropose,
};

export const brAgreements = implementPort(br, agreementsPort, rules, {
  level: 'partial',
  notes: ['huvela.pack.br.agreements.notes.first_proposer'],
});
