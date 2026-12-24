/**
 * The Brazil pack's implementation of the `pay.records` port (Lei 8.212/1991 and the eSocial
 * events S-1005 and S-1020, not legal advice). Each record is a list of fields; the `pay` area
 * checks a proposed part against it.
 *
 * - Tax Profile: whether the worker has concurrent employments (the social-security ceiling is
 *   summed across them) and, when so, how this employer withholds (the eSocial `indMV`: on the
 *   whole remuneration, on the difference up to the ceiling, or nothing because the ceiling is
 *   reached elsewhere).
 * - Pay Declaration `other_employers_remuneration`: the remuneration and contribution category at
 *   another employer for one competência, with that employer's CNPJ.
 * - Employer Pay Settings: the Legal Entity's tax classification (Tabela 08); an Establishment's
 *   CNAE, FPAS, third-party code, RAT and FAP with the year of the FAP.
 * - Tax Allocation ("lotação tributária", S-1020): its type (Tabela 10), FPAS and third-party code.
 *
 * The code lists themselves (Tabelas 08 and 10, FPAS and third-party codes) are Statutory Datasets
 * nobody has reviewed yet, so only their format is checked here
 * (needs-validation: br.pay.tax-records).
 */
import { type PayRecordsPort, type RecordDescription, payRecordsPort } from '../../../areas/pay/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

const KEY = 'huvela.pack.br.pay.records';
const NEEDS = ['br.pay.tax-records'] as const;

const taxProfile: RecordDescription = {
  kind: 'tax_profile',
  code: null,
  labelKey: `${KEY}.tax_profile`,
  needsValidation: NEEDS,
  fields: [
    { key: 'concurrentEmployment', kind: 'boolean', required: true, labelKey: `${KEY}.concurrent_employment` },
    { key: 'contributionIndicator', kind: 'code', options: ['1', '2', '3'], required: true, when: 'concurrentEmployment', labelKey: `${KEY}.contribution_indicator` },
  ],
};

const otherEmployers: RecordDescription = {
  kind: 'declaration',
  code: 'other_employers_remuneration',
  labelKey: `${KEY}.other_employers_remuneration`,
  needsValidation: NEEDS,
  fields: [
    { key: 'employerTaxId', kind: 'digits', length: 14, required: true, labelKey: `${KEY}.employer_tax_id` },
    { key: 'category', kind: 'digits', length: 3, required: true, labelKey: `${KEY}.category` },
    { key: 'remuneration', kind: 'decimal', min: 0, required: true, labelKey: `${KEY}.remuneration` },
  ],
};

const legalEntity: RecordDescription = {
  kind: 'employer_legal_entity',
  code: null,
  labelKey: `${KEY}.employer_legal_entity`,
  needsValidation: NEEDS,
  fields: [
    { key: 'taxClassification', kind: 'digits', length: 2, required: true, labelKey: `${KEY}.tax_classification` },
  ],
};

const establishment: RecordDescription = {
  kind: 'employer_establishment',
  code: null,
  labelKey: `${KEY}.employer_establishment`,
  needsValidation: NEEDS,
  fields: [
    { key: 'cnae', kind: 'digits', length: 7, required: true, labelKey: `${KEY}.cnae` },
    { key: 'fpas', kind: 'digits', length: 3, required: true, labelKey: `${KEY}.fpas` },
    { key: 'thirdPartyCode', kind: 'digits', length: 4, required: true, labelKey: `${KEY}.third_party_code` },
    { key: 'rat', kind: 'code', options: ['1', '2', '3'], required: true, labelKey: `${KEY}.rat` },
    { key: 'fap', kind: 'decimal', min: 0.5, max: 2, required: true, labelKey: `${KEY}.fap` },
    { key: 'fapYear', kind: 'year', required: true, labelKey: `${KEY}.fap_year` },
  ],
};

const allocation: RecordDescription = {
  kind: 'tax_allocation',
  code: null,
  labelKey: `${KEY}.tax_allocation`,
  needsValidation: NEEDS,
  fields: [
    { key: 'fpas', kind: 'digits', length: 3, required: true, labelKey: `${KEY}.fpas` },
    { key: 'thirdPartyCode', kind: 'digits', length: 4, required: true, labelKey: `${KEY}.third_party_code` },
  ],
};

const records: PayRecordsPort = {
  taxProfile: () => taxProfile,
  declarations: () => [otherEmployers],
  employer: scope => (scope === 'legal_entity' ? legalEntity : establishment),
  // Tabela 10 is not shipped as a dataset yet: any two-digit type is taken (see above).
  allocationKinds: [],
  allocationKindPattern: '^\\d{2}$',
  taxAllocation: () => allocation,
};

/** Brazilian Tax Profiles, declarations, Employer Pay Settings and Tax Allocations. */
export const brPayRecords = implementPort(br, payRecordsPort, records);
