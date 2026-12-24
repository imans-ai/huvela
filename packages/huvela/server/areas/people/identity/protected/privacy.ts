/**
 * Processing Registry declarations of operation group `identity/protected` of the `people` area.
 * Spread into the area's `privacy.ts`. Three activities, one per record, never joined (LGPD
 * art. 11; not legal advice):
 *
 * - `people.statutory_declarations` and `people.quota_eligibility`: class `protected`, legal
 *   obligation (the filings and the quota the employer must meet), kept with the personnel record
 *   (`labour.records`).
 * - `people.self_identification`: class `protected`, consent; disposed 30 days after the end of
 *   the last relationship (`people.self_identification`, one month in the packs' retention minima,
 *   see the group's draft notes). A withdrawal clears the answers at once.
 * - `people.composition_releases`: the Composition Releases and their Release Ledger, the Person
 *   ids each release counted (class `employment`, no protected value) and the suppressed cells
 *   (aggregates of class `protected`); legitimate interest (keeping protected data from being
 *   recovered by difference). Releases are meant to be kept five years and the ledger 24 months; the
 *   code `people.composition_releases` is in no pack's retention minima yet, so nothing is proposed
 *   for disposal until it is. A withdrawal of the Voluntary Self-identification clears the cells of
 *   the releases over it that counted the person.
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import { exportReleaseMemberships } from './aggregate';
import {
  eraseQuotaEligibility, eraseSelfIdentification, eraseStatutoryDeclarations, exportQuotaEligibility, exportSelfIdentification,
  exportStatutoryDeclarations,
} from './privacy-handlers';
import { peoplePayEquityRelease, peopleProtectedRelease, peopleQuotaEligibility, peopleSelfIdentification, peopleStatutoryDeclaration } from './schema';

export const privacy = [
  {
    activity: 'people.statutory_declarations',
    purposeKey: 'huvela.people.identity_protected.privacy.statutory_declarations',
    dataClasses: ['protected'],
    tables: [peopleStatutoryDeclaration],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportStatutoryDeclarations,
    erase: eraseStatutoryDeclarations,
  },
  {
    activity: 'people.quota_eligibility',
    purposeKey: 'huvela.people.identity_protected.privacy.quota_eligibility',
    dataClasses: ['protected'],
    tables: [peopleQuotaEligibility],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportQuotaEligibility,
    erase: eraseQuotaEligibility,
  },
  {
    activity: 'people.self_identification',
    purposeKey: 'huvela.people.identity_protected.privacy.self_identification',
    dataClasses: ['protected'],
    tables: [peopleSelfIdentification],
    legalBasis: 'consent',
    retention: 'people.self_identification',
    export: exportSelfIdentification,
    erase: eraseSelfIdentification,
  },
  {
    activity: 'people.composition_releases',
    purposeKey: 'huvela.people.identity_protected.privacy.composition_releases',
    dataClasses: ['employment', 'protected'],
    tables: [peopleProtectedRelease, peoplePayEquityRelease],
    legalBasis: 'legitimate_interest',
    retention: 'people.composition_releases',
    export: exportReleaseMemberships,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
