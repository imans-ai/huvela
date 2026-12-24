/**
 * Operation group `identity/persons` of the `people` area, server side: the Person (ADR 0014 items
 * 1 and 2), re-exported by the area's entry point.
 *
 * - Persons: `createPerson` (a civil identity and optional Identifiers; no type or status stored),
 *   `personRecord` (the Person Record frame: header and the tabs the viewer may open, each tab's
 *   registered rule deciding), `listPeople` (the specialist list: words, filters, worklists, sort,
 *   pages, inside the viewer's population).
 * - Civil identity, a Timeline: `civilIdentity` (on a date, with history), `changeCivilIdentity`
 *   (a Change or a Correction, with the Person's version).
 * - Identifiers: `addIdentifier`, `verifyIdentifier`, `endIdentifier`, `correctIdentifier`,
 *   `identifiersOf`, the exact `findPersonByIdentifier` (logged) and `identifierSchemes`.
 * - `findDuplicateCandidates` for a Person or a draft: proposals with comparison fields only.
 * - Person Sources: `registerPersonSource({ id, capability, groups })`, from another area's
 *   composition file, then `createPersonFromSource(ctx, { source, identity, contact, legalEntityId?
 *   })` inside that area's command, under its own capability, returning the duplicate proposals the
 *   actor reaches; `personSourceDuplicates` shows them before.
 * - Names: `displayName(names, purpose)` (pure) and `displayNames(ctx, { personIds, purpose })`,
 *   the one place a name is produced; only `legal` may reveal a civil name a social name hides.
 * - The `people` area's Organization settings: `peopleSettings`, `changePeopleSetting`; this group
 *   declares the Person Code and the primary scheme keys.
 * - `personsPeoplePort`: the people-port operations this group answers (display names, pickers),
 *   for the area's people-port adapter. Event `people.person.created.v1` (`personCreated`).
 *
 * Hidden: normalisation and validation through the pack serving the issuing country, the partial
 * unique index and the conflict, masking of values by the access projection, name rendering, which
 * pack serves a Person without a relationship, Person Code allocation, and how a Person is reached
 * (`registerPersonReach` in `ports.ts`).
 */
export { createPerson, changeCivilIdentity, personRecord, personCodeSeries, OVERVIEW_TAB, PERSONAL_TAB } from './persons';
export type { CreatePersonInput, PersonCreated, PersonHeader, PersonRecordView } from './persons';
export { civilIdentity } from './civil-identity';
export type { ChangeCivilIdentityInput, CivilIdentityRead, CivilIdentityValues, CivilIdentityView } from './civil-identity';
export { addIdentifier, correctIdentifier, endIdentifier, findPersonByIdentifier, identifiersOf, verifyIdentifier } from './identifiers';
export type { IdentifierInput, IdentifierLookup, IdentifierView, IdentifiersView } from './identifiers';
export { identifierSchemes, useGenericIdentity } from './identity';
export type { SchemeView, SchemesView } from './identity';
export { findDuplicateCandidates } from './duplicates';
export type { DraftProposals, DuplicateCandidate, DuplicateDraft } from './duplicates';
export { createPersonFromSource, personSourceDuplicates, registerPersonSource } from './sources';
export type { PersonFromSource, PersonFromSourceInput, PersonSource, PersonSourceContact, PersonSourceGroup } from './sources';
export { listPeople, PEOPLE_LIST_SORTS } from './list';
export type { PeopleListInput, PeopleListRow, PeopleListSort, PeopleListView } from './list';
export { displayNames, personNames, personsPeoplePort, pickPersons } from './names';
export { displayName } from './domain/names';
export type { PersonNames } from './domain/names';
export { changePeopleSetting, peopleSettings, personCodeSetting, primarySchemeSetting } from './settings';
export type { PeopleSettingView } from './settings';
export { maritalStatus } from './catalogs';
export { personCreated } from './events';
export { personIdentifierKind, personKind } from './kinds';
export { personEntity, registerPersons } from './registration';
export * as personsInputs from './inputs';
