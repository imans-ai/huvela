/**
 * The `generic` Country Pack's implementation of the `people.relationship` port, for every country
 * without a pack of its own and every pack that has not implemented the port yet ("records only"):
 *
 * - one Worker Category per kind, named after it, narrowing nothing;
 * - contract types indefinite and fixed term, without limits on duration or extensions;
 * - a Registration Series for employee, intern and officer, none for contractor and external
 *   worker;
 * - a 30-day lead time before a watched end;
 * - a review that checks structure only and reports statutory support as `unsupported`; chains
 *   always `ok`; no veto of a Registration Number correction.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type PeopleRelationshipPort, RELATIONSHIP_KINDS, type RelationshipKind, peopleRelationshipPort } from '../../../areas/people/ports';
import { generic } from '../pack';

const NON_EMPLOYEES: readonly RelationshipKind[] = ['contractor', 'external_worker'];

const relationship: PeopleRelationshipPort = {
  categories: RELATIONSHIP_KINDS.map(kind => ({
    code: kind,
    kind,
    labelKey: `huvela.pack.generic.people.categories.${kind}`,
    narrows: {},
    requiredFields: [],
    default: true,
    tableVersion: null,
    validFrom: null,
    validTo: null,
  })),
  contractTypes: [
    { type: 'indefinite', subtype: null, labelKey: 'huvela.pack.generic.people.contract_types.indefinite', kinds: [...RELATIONSHIP_KINDS], maxDuration: null, maxExtensions: null, convertsTo: null, watchEnd: false },
    { type: 'fixed_term', subtype: null, labelKey: 'huvela.pack.generic.people.contract_types.fixed_term', kinds: [...RELATIONSHIP_KINDS], maxDuration: null, maxExtensions: null, convertsTo: null, watchEnd: true },
  ],
  numbering: Object.fromEntries(RELATIONSHIP_KINDS.map(kind => [kind, NON_EMPLOYEES.includes(kind) ? 'none' : 'series'])) as PeopleRelationshipPort['numbering'],
  termEndingLeadDays: 30,
  reviewMovement() {
    return { errors: [], warnings: [], acceptances: [], documents: [], deadlines: [], statutory: 'unsupported', used: [] };
  },
  validateChain() {
    return { verdict: 'ok', findings: [], used: [] };
  },
  vetoNumberCorrection() {
    return { veto: false, labelKey: null, used: [] };
  },
};

/** Structure only: nothing is checked against the country's rules. */
export const genericPeopleRelationship = implementPort(generic, peopleRelationshipPort, relationship, {
  level: 'partial',
  notes: ['huvela.pack.generic.people.notes.relationship_records_only'],
});
