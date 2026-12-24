/**
 * Operation group `identity/lifecycle` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Access tab of the Person Record (who can see this person, where the record
 *   stands in its retention; HR) and the Former workers section of People settings (the
 *   operational window).
 * - The merge review page's parts: `useMergePreview`, `MergeForm` (`useMergePersons`); the
 *   retained-record read: `useRetainedRecord`.
 */
import { registerPeopleSettingsSection, registerRecordTab } from '../../frames';
import AccessTab from './AccessTab.vue';
import LifecycleSettingsSection from './LifecycleSettingsSection.vue';
import { ACCESS_TAB } from './types';

registerRecordTab({ id: ACCESS_TAB, labelKey: 'huvela.people.identity_lifecycle.tabs.access', order: 80, component: AccessTab });
registerPeopleSettingsSection({ id: 'identity-lifecycle.former-workers', labelKey: 'huvela.people.identity_lifecycle.settings.title', order: 90, component: LifecycleSettingsSection });

export { default as MergeForm } from './MergeForm.vue';
export { AccessTab };
export { useMergePersons, useMergePreview, usePersonAccess, useRetainedRecord } from './queries';
export { ACCESS_TAB, OPERATIONAL_WINDOW, dayAfter, matchColor } from './types';
export type {
  AccessGrantRow, AccessManagerRow, LifecycleStage, MergePreview, MergeRefusal, MergeRefusalRule, MergeRelationship, MergeResult, MergeSide, PersonAccess, RecordStage,
  RetainedRecord, RetainedRelationship, SchemeComparison, SchemeMatch,
} from './types';
