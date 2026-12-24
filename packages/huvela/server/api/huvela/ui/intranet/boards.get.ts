import { z } from 'zod';
import { representativeBoards } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.boards_manage', input: z.object({}), operation: representativeBoards });
