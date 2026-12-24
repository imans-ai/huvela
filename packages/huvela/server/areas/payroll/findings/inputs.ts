/** The shapes the `findings` group's routes accept. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

export const waiverInput = z.object({ runId: Id.schema, findingKey: z.string().min(3).max(300), reason: z.string().trim().min(5).max(1000) });
