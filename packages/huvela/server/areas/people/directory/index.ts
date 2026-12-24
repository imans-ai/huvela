/**
 * Operation group `directory` of the `people` area, server side: the Directory, the org chart and
 * the Visibility Restriction (ADR 0016 item 6), re-exported by the area's entry point.
 *
 * - `directory` (search and browse: one card per Person listing each in-scope relationship),
 *   `directoryCard`, `directoryTypeahead` (for `PersonPicker`) and `incomingColleagues` (the future
 *   manager's incoming cards).
 * - `orgChart`: units, heads, Acting Managers, members and placeholders, lazily, as of a date (today
 *   by default); a people view of reporting lines; the dates the structure changes on.
 * - `setVisibilityRestriction`, `liftVisibilityRestriction`, `visibilityRestrictions`; event
 *   `people.visibilityRestriction.changed.v1`.
 * - Registrations for composition: the settings keys, the Person Record's Visibility tab and
 *   badge, the name veil.
 *
 * Hidden: the allow-listed query every read goes through (`directory-at.ts`, the only file of the
 * group that touches the database), with the access projection as a second layer; who is listed on
 * a date; the placeholder; scope by setting; a Host User linked to no Person seeing only whom their
 * Grants reach, and nobody without one (`viewerLinked` on the page and the chart).
 */
export { directory, directoryCard, directoryTypeahead, incomingColleagues } from './directory';
export type { DirectoryInput, DirectoryPage, IncomingCard, TypeaheadItem } from './directory';
export { orgChart } from './chart';
export { directoryVisiblePeople } from './directory-at';
export { registerPublishedProfiles } from './ports';
export type { OrgChartInput, OrgChartMode, OrgChartView } from './chart';
export { liftVisibilityRestriction, setVisibilityRestriction, visibilityRestrictions } from './restrictions';
export type { LiftRestrictionInput, RestrictionView, SetRestrictionInput } from './restrictions';
export { visibilityRestrictionChanged } from './events';
export { visibilityRestrictionKind } from './kinds';
export { VISIBILITY_TAB, directoryPhotos, directoryScopeSetting, listedKindsSetting, restrictionBadges, restrictionVeil, visibilityTab } from './registration';
export { DIRECTORY_KINDS, DIRECTORY_SCOPES } from './domain/listing';
export type { CardManager, CardRelationship, DirectoryCard, DirectoryKind, DirectoryScope, PublishedFields } from './domain/listing';
export type { ChartEdge, ChartPerson, ChartPlaceholder, ChartSlot, ChartUnit } from './domain/chart';
export type { ReportNode, ReportsWindow } from './domain/reports';
export * as directoryInputs from './inputs';
