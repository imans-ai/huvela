/**
 * The `generic` Country Pack's implementation of the `intranet.representation` port. The `generic`
 * pack answers what the log's "International core" says, and `unsupported` where the port is
 * statutory.
 */
import { type RepresentationPort, representationPort } from '../../../areas/intranet/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

const rules: RepresentationPort = {
  bodies: [{ kind: 'workers_representation', constituency: 'legal_entity', employerMayPost: false, source: 'International core' }],
  removalReasons: ['offence_or_discrimination', 'personal_data', 'unlawful_disclosure'],
};
export const genericRepresentation = implementPort(generic, representationPort, rules);
