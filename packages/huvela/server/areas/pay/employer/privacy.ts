/**
 * Processing Registry declarations of operation group `employer` of the `pay` area. Spread into the
 * area's `privacy.ts`. Employer Pay Settings carry only Timeline authorship as personal data.
 *
 * - `pay.tax_allocation_overrides`: a relationship's own Tax Allocation, `payroll_financial`.
 *   Basis: legal obligation. Retention `payroll.records`. Exported and erased by the `tax` group's
 *   handlers with the rest of the person's tax facts, so only the declaration is here.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { payEmployerSettings, payTaxAllocationOverride } from './schema';

export const privacy = [
  {
    activity: 'pay.employer_settings',
    purposeKey: 'huvela.pay.employer.privacy.settings',
    dataClasses: ['directory'],
    tables: [payEmployerSettings],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
  },
  {
    activity: 'pay.tax_allocation_overrides',
    purposeKey: 'huvela.pay.employer.privacy.overrides',
    dataClasses: ['payroll_financial', 'directory'],
    tables: [payTaxAllocationOverride],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
