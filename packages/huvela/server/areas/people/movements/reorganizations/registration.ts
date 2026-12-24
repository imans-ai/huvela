/**
 * What the group registers at boot, called from its composition file: its subject kind, the
 * Reorganization Request Type and the People settings key naming the Reorganization approver.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { subjectKinds } from '../../../../kernel/ids';
import { registerPeopleSetting } from '../../identity/persons/ports';
import { reorganizationKind } from './kinds';
import { reorganizationRequest } from './request-type';
import { reorganizationApproverSetting } from './settings';

export function registerReorganizations(): void {
  subjectKinds.register(reorganizationKind, 'people');
  registerRequestType(reorganizationRequest);
  registerPeopleSetting(reorganizationApproverSetting);
}
