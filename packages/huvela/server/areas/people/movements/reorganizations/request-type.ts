/**
 * The Request Type of a Reorganization: holders of `org.manage` start it, and its case is over
 * every relationship the plan concerns; the approver named in People settings decides it (a route
 * variant kept in step with the setting, `settings.ts`), else HR. The fallback holder is the
 * administrator profile.
 */
import { defineRequestType } from '../../../../kernel/approvals';
import { REORGANIZATION_REQUEST_TYPE, reorganizationKind } from './kinds';
import { resolveReorganization } from './reorganizations';

export const reorganizationRequest = defineRequestType({
  key: REORGANIZATION_REQUEST_TYPE,
  labelKey: 'huvela.people.movements_reorganizations.request_type',
  subjectKind: reorganizationKind,
  facts: { units: 'number', people: 'number' },
  // A plan is decided over everyone it concerns, like a Movement Batch.
  batch: true,
  defaultRoute: {
    stages: [{
      key: 'hr',
      label: 'huvela.people.movements_reorganizations.stages.hr',
      approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }],
      quorum: { kind: 'any' },
      due: { amount: 5, unit: 'business_days' },
      reminders: [3],
    }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  link: subject => `/huvela/people/reorganizations?plan=${subject.id}`,
  onResolved: resolveReorganization,
});
