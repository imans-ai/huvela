/**
 * Processing Registry declarations of operation group `identity/dependants` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * `people.dependants`: Dependants and their Designations, class `personal_identity`. The basis is
 * that of each purpose (income tax, family allowance and a health plan are legal obligations or the
 * contract); the declaration names the strictest default, legal obligation, and each purpose's
 * owner refines it in the processing record. Retention: the longest of the Dependant's Designations
 * (each purpose declares its months); kept at least with the personnel record; a Dependant with no
 * Designation for 90 days is proposed for disposal (`dependantsForDisposal`, `disposeDependant`).
 * Children's data are kept to the minimum a purpose asks (LGPD art. 14; not legal advice).
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import { eraseDependants, exportDependants } from './privacy-handlers';
import { peopleDependant, peopleDependantDesignation } from './schema';

export const privacy = [
  {
    activity: 'people.dependants',
    purposeKey: 'huvela.people.identity_dependants.privacy.dependants',
    dataClasses: ['personal_identity'],
    tables: [peopleDependant, peopleDependantDesignation],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportDependants,
    erase: eraseDependants,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
