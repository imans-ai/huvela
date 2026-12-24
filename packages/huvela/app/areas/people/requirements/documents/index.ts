/**
 * Operation group `requirements/documents` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Documents tab of the Person Record (the documents each relationship needs,
 *   with HR's "ask for what is missing" and the review of uploads, then the `documents` kernel's
 *   list), which is also the documents of "My record" for the person; the people list's worklist
 *   of uploads waiting for review; the Document policies and Document requirements sections of
 *   People settings.
 * - `MyRequiredDocuments`: the person's own required documents with their state, for "My record"
 *   and "My documents" to embed.
 * - `usePersonRequirements(personId)` (`null` for the viewer's own), `useReviewQueue`,
 *   `RequirementList` and `ReviewForm` for any screen that shows or reviews required documents.
 */
import { registerPeopleSettingsSection, registerPeopleWorklist, registerRecordTab } from '../../frames';
import DocumentsTab from './DocumentsTab.vue';
import PoliciesSection from './PoliciesSection.vue';
import RequirementsSection from './RequirementsSection.vue';
import { DOCUMENTS_TAB, PENDING_REVIEW } from './types';

const KEY = 'huvela.people.requirements_documents';

registerRecordTab({ id: DOCUMENTS_TAB, labelKey: `${KEY}.tab.label`, order: 60, component: DocumentsTab });
registerPeopleWorklist({ id: PENDING_REVIEW, labelKey: `${KEY}.list.pending_review`, order: 50 });
registerPeopleSettingsSection({ id: 'requirements-documents.policies', labelKey: `${KEY}.policies.title`, order: 40, component: PoliciesSection });
registerPeopleSettingsSection({ id: 'requirements-documents.requirements', labelKey: `${KEY}.requirements.title`, order: 50, component: RequirementsSection });

export { default as MyRequiredDocuments } from './MyRequiredDocuments.vue';
export { default as RequirementList } from './RequirementList.vue';
export { default as ReviewForm } from './ReviewForm.vue';
export { DocumentsTab };
export {
  useDocumentPolicies, usePersonRequirements, useRequestMissingDocuments, useRequirementRules, useReviewDocument, useReviewQueue, useSaveDocumentPolicy,
  useSaveRequirement,
} from './queries';
export type { PolicyBody, RequirementBody, ReviewBody } from './queries';
export { DOCUMENTS_TAB as REQUIREMENTS_DOCUMENTS_TAB, PENDING_REVIEW, REQUIREMENT_STATES, STATE_COLORS as REQUIREMENT_STATE_COLORS, byUrgency } from './types';
export type {
  DocumentPolicy, OpenRequest, PersonRequirements, Policies, PolicyView, Predicate, RelationshipRequirements, RequirementRule, RequirementRules, RequirementState,
  RequirementStatus, ReviewItem, Trigger,
} from './types';
