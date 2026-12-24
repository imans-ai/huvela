/**
 * The Request Types of a change to an approved request: `time-off.amendment` and
 * `time-off.cancellation`. Whoever may start the original may start them. Their default route is a
 * time-off request's (the line manager, HR as the fallback), evaluated on the changed facts; an
 * Organization's own route for `time-off.request` is not inherited, it is published for these keys
 * too when wanted. The facts are a time-off request's, never a health or family fact. `onResolved`
 * runs the effect in the deciding transaction (`./changes.ts`).
 */
import { defineRequestType } from '../../../../kernel/approvals';
import { myRequestPage } from '../kinds';
import { timeOffRequestType } from '../request-type';
import { AMENDMENT_TYPE, CANCELLATION_TYPE, applyChangeResolution } from './changes';

export const amendmentType = defineRequestType({
  key: AMENDMENT_TYPE,
  labelKey: 'huvela.time_off_changes.request_types.amendment',
  subjectKind: 'time_off_request',
  facts: timeOffRequestType.facts,
  defaultRoute: timeOffRequestType.defaultRoute,
  link: subject => myRequestPage(subject.id),
  onResolved: applyChangeResolution,
});

export const cancellationType = defineRequestType({
  key: CANCELLATION_TYPE,
  labelKey: 'huvela.time_off_changes.request_types.cancellation',
  subjectKind: 'time_off_request',
  facts: timeOffRequestType.facts,
  defaultRoute: timeOffRequestType.defaultRoute,
  link: subject => myRequestPage(subject.id),
  onResolved: applyChangeResolution,
});
