/**
 * Operation group `relationships/external` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Employment tab's section about the parties of a contract (with the
 *   Classification Review panel), through the frame, and its draft entry for a contractor or an
 *   external worker (through `../core/sections`); the people list's worklist "Classification
 *   reviews due" and its External Party filter.
 * - The External Parties page's pieces (`ExternalPartyForm`, the composables), `ExternalPartyPicker`
 *   for any form that names a party, and the composables of every route of the group.
 */
import { registerEmploymentSection, registerPeopleFilter, registerPeopleWorklist } from '../../frames';
import { registerDraftEntry } from '../core/sections';
import DraftEngagementForm from './DraftEngagementForm.vue';
import EngagementSection from './EngagementSection.vue';
import ExternalPartyFilter from './ExternalPartyFilter.vue';
import { ENGAGEMENT_DRAFT, ENGAGEMENT_SECTION, EXTERNAL_PARTY_FILTER, REVIEWS_DUE } from './types';

registerEmploymentSection({ id: ENGAGEMENT_SECTION, labelKey: 'huvela.people.relationships_external.engagement.title', order: 30, component: EngagementSection });
registerDraftEntry({ id: ENGAGEMENT_DRAFT, labelKey: 'huvela.people.relationships_external.draft.open', order: 10, icon: 'i-lucide-handshake', component: DraftEngagementForm });
registerPeopleWorklist({ id: REVIEWS_DUE, labelKey: 'huvela.people.relationships_external.list.reviews_due', order: 70 });
registerPeopleFilter({ id: EXTERNAL_PARTY_FILTER, labelKey: 'huvela.people.relationships_external.list.external_party_filter', order: 80, component: ExternalPartyFilter });

export { default as ClassificationReviewPanel } from './ClassificationReviewPanel.vue';
export { default as ExternalPartyForm } from './ExternalPartyForm.vue';
export { default as ExternalPartyPicker } from './ExternalPartyPicker.vue';
export {
  useArchiveExternalParty, useChangeExternalParty, useClassificationReviews, useCoordinatorChoices, useCreateExternalParty, useDraftEngagement, useEngagement, useExternalParties,
  useOpenClassificationReview, useRecordClassificationReview,
} from './queries';
export type { PartyFilters, RecordReviewPayload, ReviewAnswersPayload } from './queries';
export { EXTERNAL_PARTY_ROLES, EXTERNAL_PARTY_TYPES, NON_EMPLOYEE_KINDS, ROLES_FOR_KIND, isNonEmployeeKind } from './types';
export type { ClassificationReview, ClassificationReviews, Engagement, ExternalParties, ExternalParty, ExternalPartyRole, ExternalPartyType } from './types';
