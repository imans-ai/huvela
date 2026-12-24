/**
 * Operation group `identity/persons` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - `PersonChip`: the everyday name with an initials avatar, for every screen that shows a Person.
 * - `useDisplayNames(ids, purpose)`: names for chips and lists (never the legal name).
 * - Composables of the routes: `usePeopleList`, `usePersonRecord`, `useCivilIdentity`,
 *   `useIdentifiers`, `useIdentifierSchemes`, `useDuplicateCandidates`, `usePeopleSettings` and the
 *   commands; the forms `CivilIdentityForm` and `IdentifierForm`.
 * - Contributions: the Overview and Personal tabs of the Person Record, the Persons section of
 *   People settings; `registerPeopleColumn` for other groups' columns of the people list.
 */
import { registerPeopleSettingsSection, registerRecordTab } from '../../frames';
import OverviewTab from './OverviewTab.vue';
import PersonalTab from './PersonalTab.vue';
import PersonsSettingsSection from './PersonsSettingsSection.vue';
import { OVERVIEW_TAB, PERSONAL_TAB } from './types';

registerRecordTab({ id: OVERVIEW_TAB, labelKey: 'huvela.people.identity_persons.tabs.overview', order: 10, component: OverviewTab });
registerRecordTab({ id: PERSONAL_TAB, labelKey: 'huvela.people.identity_persons.tabs.personal', order: 20, component: PersonalTab });
registerPeopleSettingsSection({ id: 'identity-persons.persons', labelKey: 'huvela.people.identity_persons.settings.title', order: 10, component: PersonsSettingsSection });

export { default as PersonChip } from './PersonChip.vue';
export { default as CivilIdentityForm } from './CivilIdentityForm.vue';
export { default as IdentifierForm } from './IdentifierForm.vue';
export { OverviewTab, PersonalTab };
export {
  useAddIdentifier, useChangeCivilIdentity, useChangePeopleSetting, useCivilIdentity, useCorrectIdentifier, useCreatePerson, useDisplayNames,
  useDraftDuplicates, useDuplicateCandidates, useEndIdentifier, useIdentifierSchemes, useIdentifiers, usePeopleList, usePeopleSettings,
  usePersonRecord, useVerifyIdentifier,
} from './queries';
export type { CivilIdentityPayload, IdentifierPayload, PeopleListQuery } from './queries';
export { registerPeopleColumn, peopleColumns } from './columns';
export type { PeopleColumn } from './columns';
export { civilIdentityPayload, civilIdentitySchema, civilIdentityState, countryOptions, defaultScheme, identifierPayload, identifierSchema, identifierState } from './forms';
export type { CivilIdentityState, IdentifierState } from './forms';
export { OVERVIEW_TAB, PERSONAL_TAB, countryName, filtersParam, isKnown, placeFailure } from './types';
export type {
  CivilIdentity, CivilIdentityEntry, DuplicateCandidate, Identifier, Identifiers, PeopleList, PeopleListRow, PeopleSetting, PersonHeader,
  PersonRecord, RecordBadge, Scheme, Schemes,
} from './types';
