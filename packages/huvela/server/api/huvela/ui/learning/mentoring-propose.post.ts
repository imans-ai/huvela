import { mentoringProposalInput, proposePair } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', input: mentoringProposalInput, operation: proposePair });
