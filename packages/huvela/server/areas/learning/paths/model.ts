import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const key = z.string().trim().regex(/^[a-z][a-z0-9_]{0,63}$/);
const definition = z.object({
  title: z.string().trim().min(1).max(200),
  order: z.enum(['ordered', 'free']),
  steps: z.array(z.object({ key, target: z.object({ kind: z.enum(['item', 'certification']), id: Id.schema }), required: z.boolean() })).min(1).max(100),
  relevantTo: z.array(z.object({ kind: z.enum(['job', 'job_level', 'competency']), id: Id.schema })).max(100).default([]),
});

export const savePathInput = z.object({ id: Id.schema.optional(), code: key, definition });
export type PathDefinition = z.output<typeof definition>;
