/**
 * Operation group `directory` of the `people` area, client side, re-exported by the area's client
 * entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - `useDirectory` (search and browse), `useDirectoryCard`, `useDirectoryTypeahead`,
 *   `useIncomingColleagues`, `useOrgChart`, `useVisibilityRestrictions` and the two restriction
 *   commands.
 * - Components: `DirectoryCardSummary` (a colleague in the list), `ColleagueCard` (the public
 *   profile), `PersonPicker` (population-aware, kind badge), `OrgChart`, `IncomingColleagues`.
 * - Contributions: the Directory section of People settings and the Visibility tab of the Person
 *   Record (its rule is on the server, under the same id), and the heads and headcounts the units
 *   chart of `org` draws in its boxes (`registerUnitSummary`).
 */
import { registerUnitSummary } from '../../org';
import { registerPeopleSettingsSection, registerRecordTab } from '../frames';
import DirectorySettingsSection from './DirectorySettingsSection.vue';
import VisibilityTab from './VisibilityTab.vue';
import { useUnitSummaries } from './queries';
import { VISIBILITY_TAB } from './types';

registerPeopleSettingsSection({ id: 'directory.directory', labelKey: 'huvela.people.directory.settings.title', order: 40, component: DirectorySettingsSection });
registerRecordTab({ id: VISIBILITY_TAB, labelKey: 'huvela.people.directory.restriction.tab', order: 90, component: VisibilityTab });
registerUnitSummary({ id: 'directory.heads', read: useUnitSummaries });

export { default as DirectoryCardSummary } from './DirectoryCardSummary.vue';
export { default as ColleagueCard } from './ColleagueCard.vue';
export { default as PersonPicker } from './PersonPicker.vue';
export { default as OrgChart } from './OrgChart.vue';
export { default as IncomingColleagues } from './IncomingColleagues.vue';
export { DirectorySettingsSection, VisibilityTab };
export {
  useDirectory, useDirectoryCard, useDirectoryTypeahead, useIncomingColleagues, useLiftVisibilityRestriction, useOrgChart, useSetVisibilityRestriction,
  useUnitSummaries, useVisibilityRestrictions,
} from './queries';
export type { DirectoryQuery, OrgChartQuery, SetRestrictionPayload } from './queries';
export { DIRECTORY_KINDS, DIRECTORY_SCOPES, VISIBILITY_TAB, badgeOf, birthdayText, childrenOf, headcountOf, rootsOf } from './types';
export type {
  CardManager, CardRelationship, ChartEdge, ChartPerson, ChartPlaceholder, ChartSlot, ChartUnit, DirectoryCard, DirectoryCardView, DirectoryKind,
  DirectoryPage, DirectoryScope, IncomingCard, OrgChartMode, OrgChartView, PublishedFields, ReportNode, ReportsWindow, RestrictionView, RestrictionsView,
  TreeChange, TypeaheadItem,
} from './types';
