import { z } from 'zod';
import { myProposals } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.propose', input: z.object({}), operation: myProposals });
