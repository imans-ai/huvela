/**
 * The `generic` Country Pack's implementation of the `people.requirements` port, for every country
 * without a pack of its own and every pack that does not implement the port:
 *
 * - the starter document types with their policy defaults: identity document, proof of address,
 *   education certificate, work permit, employment contract, contract amendment, internship
 *   agreement, service contract;
 * - no forbidden type and no type that needs a justification: those are statutory and belong to a
 *   country's pack;
 * - requirements that only warn: an identity document and a proof of address for everyone at
 *   confirmation, a work permit before the start for a foreign national, and the contract of each
 *   kind (employment contract, internship agreement, service contract);
 * - completeness for confirmation as the legal name plus the start date.
 *
 * Nothing here is statutory; completeness reports "records only" for a Legal Entity it serves.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type DocumentTypeDefault, type PeopleRequirementsPort, peopleRequirementsPort } from '../../../areas/people/ports';
import { generic } from '../pack';

const LABEL = 'huvela.pack.generic.people.requirements';

const type = (code: string, policy: Omit<DocumentTypeDefault, 'type' | 'labelKey' | 'retentionRule' | 'acceptanceLevel' | 'readBy' | 'evidences'> & Partial<DocumentTypeDefault>): DocumentTypeDefault => ({
  type: code,
  labelKey: `${LABEL}.types.${code}`,
  retentionRule: 'labour.records',
  acceptanceLevel: null,
  readBy: ['self', 'hr'],
  evidences: null,
  ...policy,
});

const requirements: PeopleRequirementsPort = {
  version: '2026.11.1',
  documentTypes: [
    type('identity_document', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: true, expiryLeadDays: 30, uploadedBy: ['self', 'hr'], evidences: 'names' }),
    type('proof_of_address', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['self', 'hr'], evidences: 'address' }),
    type('education_certificate', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['self', 'hr'], evidences: 'education' }),
    type('work_permit', { subject: 'person', dataClass: 'personal_identity', tracksExpiry: true, expiryLeadDays: 60, uploadedBy: ['self', 'hr'], evidences: 'immigration' }),
    type('employment_contract', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature', readBy: ['self', 'hr'] }),
    type('contract_amendment', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature', readBy: ['self', 'hr'] }),
    type('internship_agreement', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: 'simple_signature', readBy: ['self', 'hr'] }),
    type('service_contract', { subject: 'relationship', dataClass: 'employment', tracksExpiry: false, expiryLeadDays: null, uploadedBy: ['hr'], acceptanceLevel: null, readBy: ['self', 'hr'] }),
  ],
  forbiddenTypes: [],
  justificationTypes: [],
  requirements: [
    { key: 'identity_document', type: 'identity_document', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10 },
    { key: 'proof_of_address', type: 'proof_of_address', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10 },
    { key: 'work_permit', type: 'work_permit', predicates: [{ kind: 'foreign_national' }], trigger: { kind: 'before_start', days: 0 }, severity: 'warn', dueDays: 10 },
    { key: 'employment_contract', type: 'employment_contract', predicates: [{ kind: 'relationship_kind', values: ['employee', 'officer'] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
    { key: 'internship_agreement', type: 'internship_agreement', predicates: [{ kind: 'relationship_kind', values: ['intern'] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
    { key: 'service_contract', type: 'service_contract', predicates: [{ kind: 'relationship_kind', values: ['contractor'] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
  ],
  completeness: [
    { key: 'legal_name', purpose: 'confirmation', categories: null, kinds: null, field: 'legal_name', severity: 'block', labelKey: `${LABEL}.fields.legal_name` },
    { key: 'start_date', purpose: 'confirmation', categories: null, kinds: null, field: 'start_date', severity: 'block', labelKey: `${LABEL}.fields.start_date` },
  ],
};

/** Records only: the starter types and warnings, nothing statutory. */
export const genericPeopleRequirements = implementPort(generic, peopleRequirementsPort, requirements, {
  level: 'partial',
  notes: ['huvela.pack.generic.people.notes.requirements_records_only'],
});
