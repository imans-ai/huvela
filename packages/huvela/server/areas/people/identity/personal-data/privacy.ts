/**
 * Processing Registry declarations of operation group `identity/personal-data` of the `people`
 * area. Spread into the area's `privacy.ts`.
 *
 * - `people.contact_address`: personal e-mail and phones, addresses and immigration data
 *   (`personal_identity`; who recorded each Timeline row is `directory`). Default basis: the contract and the legal obligations it carries; kept
 *   with the personnel record (`labour.records`).
 * - `people.profile`: the profile and the Directory's opt-in fields (`directory`), published by the
 *   person's choice. Default basis: legitimate interest. The default is to unpublish
 *   at the end of the last day and dispose 90 days later (retention code `people.profile`, three
 *   months in the `br` retention minima since 2026.3; a pack without the entry retains it).
 * - `people.emergency_contacts`: a third party's name and phone (`personal_identity`). Default
 *   basis: legitimate interest; restricted at the end and disposed 90 days later (retention code
 *   `people.emergency_contacts`, three months like the profile's).
 * - `people.change_requests`: every change of personal data and its proposed values (the class of
 *   the field group). Kept as long as the field they changed: with the personnel record.
 *
 * Exports redact a third party's data (emergency contacts); erase handlers delete the rows and leave
 * the Person as a tombstone. Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import {
  eraseChangeRequests, eraseContactAndAddress, eraseEmergencyContacts, eraseProfile, exportChangeRequests, exportContactAndAddress, exportEmergencyContacts,
  exportProfile,
} from './privacy-handlers';
import { peopleAddress, peopleChangeRequest, peopleContact, peopleEmergencyContact, peopleImmigration, peopleProfile } from './schema';

export const privacy = [
  {
    activity: 'people.contact_address',
    purposeKey: 'huvela.people.identity_personal_data.purposes.contact_address',
    dataClasses: ['personal_identity', 'directory'],
    tables: [peopleContact, peopleAddress, peopleImmigration],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportContactAndAddress,
    erase: eraseContactAndAddress,
  },
  {
    activity: 'people.profile',
    purposeKey: 'huvela.people.identity_personal_data.purposes.profile',
    dataClasses: ['directory'],
    tables: [peopleProfile],
    legalBasis: 'legitimate_interest',
    retention: 'people.profile',
    export: exportProfile,
    erase: eraseProfile,
  },
  {
    activity: 'people.emergency_contacts',
    purposeKey: 'huvela.people.identity_personal_data.purposes.emergency_contacts',
    dataClasses: ['personal_identity'],
    tables: [peopleEmergencyContact],
    legalBasis: 'legitimate_interest',
    retention: 'people.emergency_contacts',
    export: exportEmergencyContacts,
    erase: eraseEmergencyContacts,
  },
  {
    activity: 'people.change_requests',
    purposeKey: 'huvela.people.identity_personal_data.purposes.change_requests',
    dataClasses: ['personal_identity', 'directory'],
    tables: [peopleChangeRequest],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportChangeRequests,
    erase: eraseChangeRequests,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
