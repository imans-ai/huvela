/**
 * The Brazil Country Pack's implementation of the `intranet.representation` port.
 */
import { type RepresentationPort, representationPort } from '../../../areas/intranet/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

// CF art. 11; CLT arts. 510-A to 510-D. Applicability awaits specialist validation.
const rules: RepresentationPort = {
  bodies: [
    { kind: 'category_union', constituency: 'legal_entity', employerMayPost: false, source: 'TST PN 104' },
    { kind: 'cipa', constituency: 'establishment', employerMayPost: true, source: 'NR-5' },
    { kind: 'employee_commission', constituency: 'legal_entity', employerMayPost: false, source: 'CLT art. 510-A' },
    { kind: 'union_delegate', constituency: 'establishment', employerMayPost: false, source: 'ILO Convention 135' },
  ],
  removalReasons: ['offence_or_discrimination', 'personal_data', 'unlawful_disclosure', 'party_political_propaganda'],
};
export const brRepresentation = implementPort(br, representationPort, rules);
