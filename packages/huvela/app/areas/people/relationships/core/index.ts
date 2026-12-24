/**
 * Operation group `relationships/core` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Employment tab of the Person Record; the people list's status and Legal
 *   Entity filters and columns and its worklists "unconfirmed starts" and "terms ending"; the
 *   Employment relationships section of People settings (Registration Series formats, the
 *   term-ending lead time); HR's Home card "Active relationships" (`headcountTrendCard`, listed in
 *   the chains group's `homeCards`).
 * - `useRelationshipFacts(personId, on?)`: a Person's relationships with their facts, for any
 *   screen that shows them; the draft form and the relationship actions with their composables.
 * - The hand-over to `journeys`: `useHandoverOptions` (whether it takes over the new-person page
 *   and the termination step) and `useHandOverHiring`.
 */
import { defineHomeCard } from '../../../../kernel/screens';
import { registerPeopleFilter, registerPeopleSettingsSection, registerPeopleWorklist, registerRecordTab } from '../../frames';
import { registerPeopleColumn } from '../../identity/persons/columns';
import EmploymentTab from './EmploymentTab.vue';
import HeadcountTrendCard from './HeadcountTrendCard.vue';
import LegalEntityCell from './LegalEntityCell.vue';
import LegalEntityFilter from './LegalEntityFilter.vue';
import RegistrationSeriesSection from './RegistrationSeriesSection.vue';
import StatusCell from './StatusCell.vue';
import StatusFilter from './StatusFilter.vue';
import { EMPLOYMENT_TAB, HEADCOUNT_TREND_CARD, LEGAL_ENTITY_COLUMN, LEGAL_ENTITY_FILTER, STATUS_COLUMN, STATUS_FILTER, TERMS_ENDING, UNCONFIRMED_STARTS } from './types';

registerRecordTab({ id: EMPLOYMENT_TAB, labelKey: 'huvela.people.relationships_core.tab', order: 30, component: EmploymentTab });
registerPeopleWorklist({ id: UNCONFIRMED_STARTS, labelKey: 'huvela.people.relationships_core.list.unconfirmed_starts', order: 10 });
registerPeopleWorklist({ id: TERMS_ENDING, labelKey: 'huvela.people.relationships_core.list.terms_ending', order: 20 });
registerPeopleFilter({ id: STATUS_FILTER, labelKey: 'huvela.people.relationships_core.list.status_filter', order: 10, component: StatusFilter });
registerPeopleFilter({ id: LEGAL_ENTITY_FILTER, labelKey: 'huvela.people.relationships_core.list.legal_entity_filter', order: 20, component: LegalEntityFilter });
registerPeopleColumn({ id: STATUS_COLUMN, labelKey: 'huvela.people.relationships_core.list.status_column', order: 10, component: StatusCell });
registerPeopleColumn({ id: LEGAL_ENTITY_COLUMN, labelKey: 'huvela.people.relationships_core.list.legal_entity_column', order: 20, component: LegalEntityCell });
registerPeopleSettingsSection({ id: 'relationships-core.series', labelKey: 'huvela.people.relationships_core.settings.title', order: 20, component: RegistrationSeriesSection });

/**
 * HR's Home card of active relationships. The people area's client entry takes one `homeCards`
 * list, so the relationships groups' cards are listed together in the chains group's entry, which
 * builds on this one.
 */
export const headcountTrendCard = defineHomeCard({ id: HEADCOUNT_TREND_CARD, component: HeadcountTrendCard });

export { default as DraftRelationshipForm } from './DraftRelationshipForm.vue';
export { default as RelationshipActionForm } from './RelationshipActionForm.vue';
export { EmploymentTab };
export { draftEntries, registerDraftEntry } from './sections';
export type { DraftEntry } from './sections';
export {
  useCancelRelationship, useChangeWorkContact, useConfirmRelationship, useCorrectRegistrationNumber, useDraftOptions, useDraftRelationship, useHandOverHiring,
  useHandoverOptions, useRelationshipFacts,
} from './queries';
export type { DraftPayload } from './queries';
export {
  DRAFTABLE_KINDS, EMPLOYMENT_TAB as RELATIONSHIPS_EMPLOYMENT_TAB, STATE_COLORS, cellsOf, defaultRelationship, displayState, headcountOf, isNumberedKind, kindWord,
  monthLabel,
} from './types';
export type {
  ContractTermsEntry, DraftOptions, Employment, EmploymentRelationship, Finding, HandoverOptions, HandoverView, HeadcountPoint, RelationshipAction, RelationshipCell,
  RelationshipKind, RelationshipState, Traits,
} from './types';
