/**
 * Processing Registry declarations of operation group `leaves` of the `time-off` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `time-off.certificates`: certificate intake and the clinical record (`health_occupational`,
 *   `health_clinical`). Default basis: legal obligation and the exercise of rights over sensitive
 *   data; retention under its own rule, `time-off.certificates`: one record instance per Absence,
 *   whose purpose ends on the absence's last day; the `br` pack proposes five years from it,
 *   awaiting validation (`./retention.ts`). Disposal deletes that absence's certificates, clinical
 *   record and files.
 * - `time-off.leave_cases`: Benefit and Return Cases, parental facts and Protection Facts
 *   (`health_occupational`, `time`; the evidence of a family event is `personal_identity`). Default
 *   basis: legal obligation; kept with the personnel record (`labour.records`).
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseCases, eraseCertificates, exportCases, exportCertificates } from './privacy-handlers';
import { timeOffBenefitCase, timeOffCertificate, timeOffClinicalRecord, timeOffParentalLeave, timeOffProtectionFact, timeOffReturnCase } from './schema';

export const privacy = [
  {
    activity: 'time-off.certificates',
    purposeKey: 'huvela.time_off.leaves.purposes.certificates',
    dataClasses: ['health_occupational', 'health_clinical'],
    tables: [timeOffCertificate, timeOffClinicalRecord],
    legalBasis: 'legal_obligation',
    retention: 'time-off.certificates',
    export: exportCertificates,
    erase: eraseCertificates,
  },
  {
    activity: 'time-off.leave_cases',
    purposeKey: 'huvela.time_off.leaves.purposes.leave_cases',
    dataClasses: ['health_occupational', 'time', 'personal_identity'],
    tables: [timeOffBenefitCase, timeOffReturnCase, timeOffParentalLeave, timeOffProtectionFact],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportCases,
    erase: eraseCases,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
