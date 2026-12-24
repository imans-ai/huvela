/**
 * Operation group `identity/personal-data` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Composables of the routes: `useMyPersonalData`, `usePersonalData`, the change, withdraw,
 *   resubmit and decide commands, `useChangeRequestQueue`, `useChangeRequestDetail` and the
 *   field-group policies.
 * - Components: `ChangeForm` (one slideover for every field group, for the person or for HR),
 *   `FieldGroupCard`, `RequestList`, `ChangeRequestPanel` (HR's decision on one request).
 * - Contributions: the Contact and profile tab of the Person Record, the immigration worklist of
 *   the people list, the field-group policies section of People settings.
 * - `registerPrivacySection`: the frame of For me › My privacy, which other groups extend.
 */
import { registerPeopleSettingsSection, registerPeopleWorklist, registerRecordTab } from '../../frames';
import PersonalDataTab from './PersonalDataTab.vue';
import PoliciesSettingsSection from './PoliciesSettingsSection.vue';
import { IMMIGRATION_EXPIRING, PERSONAL_DATA_TAB, POLICY_SECTION } from './types';

registerRecordTab({ id: PERSONAL_DATA_TAB, labelKey: 'huvela.people.identity_personal_data.tab', order: 25, component: PersonalDataTab });
registerPeopleWorklist({ id: IMMIGRATION_EXPIRING, labelKey: 'huvela.people.identity_personal_data.worklists.immigration_expiring', order: 30 });
registerPeopleSettingsSection({ id: POLICY_SECTION, labelKey: 'huvela.people.identity_personal_data.settings.title', order: 20, component: PoliciesSettingsSection });

export { default as ChangeForm } from './ChangeForm.vue';
export { default as ChangeRequestPanel } from './ChangeRequestPanel.vue';
export { default as FieldGroupCard } from './FieldGroupCard.vue';
export { default as RequestList } from './RequestList.vue';
export { PersonalDataTab, PoliciesSettingsSection };
export {
  QUEUE_DEFAULTS, QUEUE_FILTERS, QUEUE_STATES, useChangeMyPersonalData, useChangePersonalData, useChangeRequestDetail, useChangeRequestQueue,
  useDecideChangeRequest, useFieldGroupPolicies, useMyPersonalData, usePersonalData, useResubmitChangeRequest, useSetFieldGroupPolicy,
  useWithdrawChangeRequest,
} from './queries';
export type { ChangePayload, DecisionPayload, QueueFilter, ResubmitPayload, UploadFile } from './queries';
export { privacySections, registerPrivacySection } from './privacy-sections';
export type { PrivacySection } from './privacy-sections';
export {
  FIELD_GROUPS as PERSONAL_DATA_GROUPS, IMMIGRATION_EXPIRING, PERSONAL_DATA_TAB, PUBLICATION_FIELDS, RECORD_SECTIONS, groupOf, isOpenRequest, policyIcon,
  requestColor as changeRequestColor,
} from './types';
export type {
  ChangeRequest, ChangeRequestDetail, ChangeRequestQueue, FieldGroup as PersonalDataGroup, FieldGroupView, MyPersonalData, PersonalData, QueueItem,
} from './types';
