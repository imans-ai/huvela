/**
 * The `br` Country Pack's implementation of the `people.requirements` port, registered from the
 * `people` area's `requirements/documents` composition part. Declarative, like the port.
 *
 * - **Document types** with their Brazilian policy defaults: the identity document, the proof of
 *   address, the education certificate, the residence permit of a foreign national, the employment
 *   contract and its amendments (written agreement, CLT art. 468), the internship agreement (the
 *   termo de compromisso, Lei 11.788/2008 art. 3, II), the service contract, and the criminal-record
 *   certificate, read by HR only. Copies are collected for a purpose; the CTPS is digital and
 *   identified by the CPF, so no paper card is asked for.
 * - **Forbidden types** (Lei 9.029/1995 art. 2, I): pregnancy and sterilisation certificates, refused
 *   at upload and in a requirement.
 * - **Types that need a justification**: the criminal-record certificate, only where the law or the
 *   nature of the Job justifies it, recorded on a requirement that names the Job.
 * - **Requirements**: the same keys as the `generic` set, so that an Organization's "held outside
 *   Huvela" marks carry over; the employment contract is asked of employees only (a statutory
 *   director has no employment contract). Each only warns: none is a legal condition of the start.
 * - **Completeness for `confirmation`**: the legal name and the start date block, as everywhere; the
 *   other fields S-2200 and S-2300 carry (birth date, nationality, CPF) and, for employees, the place
 *   of work and the Job warn.
 *
 * Not legal advice; the points a specialist must confirm are in `./needs-validation.ts`.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type DocumentTypeDefault, type PeopleRequirementsPort, peopleRequirementsPort } from '../../../areas/people/ports';
import { br } from '../pack';

const KEY = 'huvela.pack.br.people.rules.requirements';

const type = (code: string, policy: Omit<DocumentTypeDefault, 'type' | 'labelKey' | 'retentionRule' | 'acceptanceLevel' | 'readBy' | 'evidences'> & Partial<DocumentTypeDefault>): DocumentTypeDefault => ({
  type: code,
  labelKey: `${KEY}.types.${code}`,
  retentionRule: 'labour.records',
  acceptanceLevel: null,
  readBy: ['self', 'hr'],
  evidences: null,
  ...policy,
});

const LEI_9029 = 'Lei 9.029/1995, art. 2º, I';

const requirements: PeopleRequirementsPort = {
  version: '2026.1',
  documentTypes: [
    type('identity_document', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: true, expiryLeadDays: 30, uploadedBy: ['self', 'hr'], evidences: 'names' }),
    type('proof_of_address', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['self', 'hr'], evidences: 'address' }),
    type('education_certificate', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['self', 'hr'], evidences: 'education' }),
    type('work_permit', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: true, expiryLeadDays: 60, uploadedBy: ['self', 'hr'], evidences: 'immigration' }),
    type('employment_contract', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature' }),
    type('contract_amendment', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature' }),
    type('internship_agreement', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature' }),
    type('service_contract', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'] }),
    type('criminal_record_certificate', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['self', 'hr'], readBy: ['hr'] }),
  ],
  // needs-validation: br.people.restricted-documents
  forbiddenTypes: [
    { type: 'pregnancy_certificate', labelKey: `${KEY}.types.pregnancy_certificate`, source: LEI_9029, awaitingValidation: true },
    { type: 'sterilisation_certificate', labelKey: `${KEY}.types.sterilisation_certificate`, source: LEI_9029, awaitingValidation: true },
  ],
  justificationTypes: [
    {
      type: 'criminal_record_certificate',
      labelKey: `${KEY}.types.criminal_record_certificate`,
      source: 'TST, IRR 243000-58.2013.5.13.0023 (Tema 1, 2017)',
      awaitingValidation: true,
    },
  ],
  requirements: [
    { key: 'identity_document', type: 'identity_document', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10 },
    { key: 'proof_of_address', type: 'proof_of_address', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10 },
    { key: 'work_permit', type: 'work_permit', predicates: [{ kind: 'foreign_national' }], trigger: { kind: 'before_start', days: 0 }, severity: 'warn', dueDays: 10 },
    { key: 'employment_contract', type: 'employment_contract', predicates: [{ kind: 'relationship_kind', values: ['employee'] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
    { key: 'internship_agreement', type: 'internship_agreement', predicates: [{ kind: 'relationship_kind', values: ['intern'] }], trigger: { kind: 'before_start', days: 0 }, severity: 'warn', dueDays: 5 },
    { key: 'service_contract', type: 'service_contract', predicates: [{ kind: 'relationship_kind', values: ['contractor'] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
  ],
  // needs-validation: br.people.person-fields
  completeness: [
    { key: 'legal_name', purpose: 'confirmation', categories: null, kinds: null, field: 'legal_name', severity: 'block', labelKey: `${KEY}.fields.legal_name` },
    { key: 'start_date', purpose: 'confirmation', categories: null, kinds: null, field: 'start_date', severity: 'block', labelKey: `${KEY}.fields.start_date` },
    { key: 'birth_date', purpose: 'confirmation', categories: null, kinds: null, field: 'birth_date', severity: 'warn', labelKey: `${KEY}.fields.birth_date` },
    { key: 'nationality', purpose: 'confirmation', categories: null, kinds: null, field: 'nationality', severity: 'warn', labelKey: `${KEY}.fields.nationality` },
    { key: 'cpf', purpose: 'confirmation', categories: null, kinds: null, field: 'primary_identifier', severity: 'warn', labelKey: `${KEY}.fields.cpf` },
    { key: 'work_setting', purpose: 'confirmation', categories: null, kinds: ['employee'], field: 'work_setting', severity: 'warn', labelKey: `${KEY}.fields.work_setting` },
    { key: 'assignment', purpose: 'confirmation', categories: null, kinds: ['employee'], field: 'assignment', severity: 'warn', labelKey: `${KEY}.fields.assignment` },
  ],
};

/** The Brazilian document types, the forbidden and justification-only ones, requirements and completeness. */
export const brPeopleRequirements = implementPort(br, peopleRequirementsPort, requirements, {
  level: 'partial',
  notes: ['huvela.pack.br.people.rules.notes.requirements'],
});
