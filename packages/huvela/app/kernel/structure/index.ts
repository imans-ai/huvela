/**
 * Client entry point of the `structure` kernel module: the employer structure screens (ADR 0004).
 * Never imports `server/` (ADR 0010); the response types in `./forms` mirror the routes under
 * `/api/huvela/ui/structure/`.
 *
 * - Reads: `useLegalEntities`, `useEstablishments`, `useWorkLocations`, `useStructureStatus`,
 *   `useStructureChoices`, `useIdentifierKinds`; for the list pages `useLegalEntityList`,
 *   `useEstablishmentList` and `useWorkLocationList` over a `useHuvelaListState` of
 *   `LEGAL_ENTITY_FILTERS`, `ESTABLISHMENT_FILTERS` or `WORK_LOCATION_FILTERS` (a tax identifier is
 *   found with or without its mask).
 * - Changes: `useDeactivation(record)` asks for confirmation and deactivates one record.
 * - Components: `LegalEntityForm`, `EstablishmentForm`, `WorkLocationForm` (create and edit
 *   slideovers), `FirstRunForm`, and `StructurePicker`, which hides itself while there is only one
 *   choice (any screen that asks for a Legal Entity, an Establishment or a Work Location uses it).
 * - Home: the first-run card, shown until a Legal Entity exists.
 */
import { defineHomeCard } from '../screens';
import FirstRunCard from './FirstRunCard.vue';

export {
  ESTABLISHMENT_FILTERS, LEGAL_ENTITY_FILTERS, WORK_LOCATION_FILTERS, useDeactivation, useEstablishmentList, useEstablishments, useIdentifierKinds,
  useLegalEntities, useLegalEntityList, useStructureChoices, useStructureStatus, useWorkLocationList, useWorkLocations,
} from './queries';
export { WORK_LOCATION_KINDS, choiceOptions, pickerState } from './forms';
export type {
  Address, EstablishmentAttributes, EstablishmentRow, IdentifierKinds, Jurisdiction, LegalEntityRow, PickerOption, StructureChoices,
  StructureStatus, WorkLocationKind, WorkLocationRow,
} from './forms';
export { default as EstablishmentForm } from './EstablishmentForm.vue';
export { default as FirstRunForm } from './FirstRunForm.vue';
export { default as LegalEntityForm } from './LegalEntityForm.vue';
export { default as StructurePicker } from './StructurePicker.vue';
export { default as WorkLocationForm } from './WorkLocationForm.vue';

export const homeCards = [defineHomeCard({ id: 'structure.first-run', component: FirstRunCard })];
