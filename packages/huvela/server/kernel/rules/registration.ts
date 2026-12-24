/**
 * What the rules module registers at boot, called from its composition file: the subject kinds of
 * a Company Policy and of the agreements part, the candidate sources (the Company Policy, the
 * clause versions of confirmed Collective Agreements, individual agreements), the restatement of
 * decisions when a Clause Version retroacts. The Rule Parameters are declared and registered by
 * the modules that read them (the `worktime.*` catalogue by `worktime`). A merge of two Persons
 * leaves its Timeline rows as they were.
 */
import { subjectKinds } from '../ids';
import { registerMergeRepoint } from '../people-port';
import { agreementClauseKind, collectiveAgreementKind, handleRetroactiveApprovals } from './agreements';
import { agreementSource, applicabilityDecisionKind, restateRetroactive } from './applicability';
import { individualAgreementKind, individualAgreementSource } from './individual';
import { rulesMergeRepoint } from './merge';
import { companyPolicyKind, companyPolicySource } from './policies';
import { registerCandidateSource } from './registry';

export function registerRules(): void {
  subjectKinds.register(companyPolicyKind, 'rules');
  subjectKinds.register(collectiveAgreementKind, 'rules');
  subjectKinds.register(agreementClauseKind, 'rules');
  subjectKinds.register(applicabilityDecisionKind, 'rules');
  subjectKinds.register(individualAgreementKind, 'rules');
  registerCandidateSource(companyPolicySource);
  registerCandidateSource(agreementSource);
  registerCandidateSource(individualAgreementSource);
  handleRetroactiveApprovals(restateRetroactive);
  registerMergeRepoint(rulesMergeRepoint);
}
