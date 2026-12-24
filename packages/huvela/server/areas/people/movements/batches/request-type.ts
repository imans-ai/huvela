/**
 * The Request Type of a Movement Batch: HR over every Legal Entity in the
 * batch, one holder whose Grant covers every member; when no holder covers them all, the approvals
 * module answers with the groups to split the batch into. The fallback holder is the administrator
 * profile, as for every people request. The facts a variant may route on are the Movement type and
 * the number of rows.
 */
import { defineRequestType } from '../../../../kernel/approvals';
import { resolveBatch } from './batches';
import { BATCH_REQUEST_TYPE, movementBatchKind } from './kinds';

export const movementBatchRequest = defineRequestType({
  key: BATCH_REQUEST_TYPE,
  labelKey: 'huvela.people.movements_batches.request_type',
  subjectKind: movementBatchKind,
  facts: { movementType: 'code', size: 'number' },
  batch: true,
  defaultRoute: {
    stages: [{
      key: 'hr',
      label: 'huvela.people.movements_batches.stages.hr',
      approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'employment' }],
      quorum: { kind: 'any' },
      due: { amount: 5, unit: 'business_days' },
      reminders: [3],
    }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 60, unit: 'calendar_days' },
  },
  link: subject => `/huvela/people/batches?batch=${subject.id}`,
  onResolved: resolveBatch,
});
