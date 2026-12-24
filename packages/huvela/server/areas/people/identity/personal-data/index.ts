/**
 * Operation group `identity/personal-data` of the `people` area, server side: the field groups of a
 * Person beyond the civil identity, how they change and the person's own record, re-exported by the
 * area's entry point.
 *
 * - Reads: `personalData` (staff, the Person Record) and `myPersonalData` (the person, For me › My
 *   record): every field group with its policy, revision, visibility and pending request, and the
 *   values the reader's rule lets through; the person also gets their relationships and requests.
 * - `changePersonalData` / `changeMyPersonalData` → `applied` or `requested`: the group's policy
 *   (`direct`, `request`, `hr_only`) and the author decide; an HR edit is applied with a reason.
 * - The Personal Data Change Request: `decideChangeRequest` (approve, reject or return, with a
 *   reclassification), `withdrawChangeRequest`, `resubmitChangeRequest`, HR's `changeRequestQueue`
 *   and `changeRequestDetail`.
 * - The Organization's policies: `fieldGroupPolicies`, `setFieldGroupPolicy`.
 * - Event `people.personalData.applied.v1` (`personalDataApplied`), Notification types, the request
 *   type, the due-work kind `people.immigrationExpiring` and its worklist.
 *
 * Hidden: the policy lookup and its pack bounds, the storage of each group (Timelines, rows,
 * overwrite with audit) and the civil-identity write of `identity/persons`, the request type and
 * its route, evidence as Documents, the expected-revision check, pack-data validation and upgrade,
 * and who may read or decide (the self rule, a class holder, never the line manager).
 */
export { changeMyPersonalData, changePersonalData } from './changes';
export type { ChangePersonalDataInput, ChangeResult } from './changes';
export { changeRequestDetail, changeRequestQueue, decideChangeRequest, resubmitChangeRequest, withdrawChangeRequest } from './requests';
export type { ChangeRequestDetail, ChangeRequestQueue, DecideChangeRequestInput, QueueItem, ResubmitChangeRequestInput } from './requests';
export { myPersonalData, personalData } from './reads';
export type {
  AddressView, CivilView, ContactView, EmergencyContactView, FieldGroupView, ImmigrationView, MyPersonalDataView, MyRelationshipView, PersonalDataView,
  ProfileView,
} from './reads';
export type { ChangeRequestView } from './request-views';
export { fieldGroupPolicies, policiesSetting, setFieldGroupPolicy } from './policies';
export type { FieldGroupPoliciesView, FieldGroupPolicyView } from './policies';
export { CHANGE_REQUEST_TYPE, changeRequestType } from './request-type';
export { personalDataApplied } from './events';
export { changeRequestDecidedType, personalDataChangedType } from './notices';
export { IMMIGRATION_EXPIRING, immigrationExpiringWork } from './work';
export { PERSONAL_DATA_TAB, registerPersonalData } from './registration';
export { FIELD_GROUPS as PERSONAL_DATA_GROUPS, FIELD_GROUP_RULES as PERSONAL_DATA_GROUP_RULES } from './domain/policy';
export { changeRequestKind } from './kinds';
export * as personalDataInputs from './inputs';
export { personAvatars, profilePhoto, staffProfilePhoto } from './photos';
