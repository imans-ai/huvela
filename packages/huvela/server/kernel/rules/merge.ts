/**
 * What a merge of two Persons does to the Person ids the rules module stores: nothing.
 * Applicability decisions and individual agreements are Timeline rows, never rewritten; they also
 * name the Employment Relationship, which the merge moves to the survivor as it is, so they keep
 * resolving for it.
 */
import type { MergeRepoint } from '../people-port';
import { applicabilityDecision, individualAgreement } from './schema';

export const rulesMergeRepoint: MergeRepoint = {
  module: 'rules',
  keeps: [applicabilityDecision.personId, individualAgreement.personId],
  repoint: async () => {},
};
