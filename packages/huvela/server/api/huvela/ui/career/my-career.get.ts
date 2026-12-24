import { z } from 'zod';
import { myCareer } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: z.object({}), operation: myCareer });
