/**
 * Processing Registry declarations of operation group `identity/persons` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `people.civil_identity`: the civil identity (class `personal_identity`), with the derived names
 *   lists and the Directory show (`directory`). Default basis: the contract (the employment
 *   relationship needs to know who the person is); kept with the personnel record.
 * - `people.identifiers`: identifiers such as the CPF (`personal_identity`). Default basis: legal
 *   obligation (filings are keyed by them); kept with the personnel record.
 *
 * Both are kept under the labour-records rule of the Country Pack (in Brazil a conservative five
 * years plus the filing window after the last relationship ends; not
 * legal advice). The export handlers return every row, history included; the erase
 * handlers delete the rows and leave the Person as a tombstone.
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import { eraseCivilIdentity, eraseIdentifiers, exportCivilIdentity, exportIdentifiers } from './privacy-handlers';
import { peopleCivilIdentity, peoplePersonIdentifier } from './schema';

export const privacy = [
  {
    activity: 'people.civil_identity',
    purposeKey: 'huvela.people.identity_persons.privacy.civil_identity',
    dataClasses: ['personal_identity', 'directory'],
    tables: [peopleCivilIdentity],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportCivilIdentity,
    erase: eraseCivilIdentity,
  },
  {
    activity: 'people.identifiers',
    purposeKey: 'huvela.people.identity_persons.privacy.identifiers',
    dataClasses: ['personal_identity'],
    tables: [peoplePersonIdentifier],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportIdentifiers,
    erase: eraseIdentifiers,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
