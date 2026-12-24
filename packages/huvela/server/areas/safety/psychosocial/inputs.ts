import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { rule } from '../exposure/store';

const code = z.string().max(60).regex(/^[a-z][a-z0-9_]*$/);
const text = z.string().trim().min(1).max(1600);
const scope = z.object({ kind: z.enum(['establishment', 'unit', 'exposure_group']), id: Id.schema }).strict();
export type Scope = z.infer<typeof scope>;

const instrument = z.object({
  title: text,
  items: z.array(z.object({
    id: code,
    text,
    factor: code,
    direction: z.enum(['ascending', 'descending']),
    bands: z.array(code).min(2).max(11),
  }).strict()).min(1).max(100),
}).strict().refine(value => new Set(value.items.map(item => item.id)).size === value.items.length);

export type Instrument = z.infer<typeof instrument>;

export function loadTemplate(value: unknown): Instrument {
  const result = instrument.safeParse(value);
  if (!result.success) rule('psychosocial_template', 'invalid_input');
  return result.data;
}

export const planInput = z.object({ title: text, scope, professionalId: Id.schema, method: z.enum(['survey', 'qualitative']), template: z.unknown().optional() }).strict();
export const assessmentInput = z.object({ assessmentId: Id.schema }).strict();
export const minimumInput = z.object({ minimum: z.number().int().min(5).max(10), reason: text }).strict();
export const evidenceInput = assessmentInput.extend({ kind: z.enum(['document', 'climate_theme', 'goal_statistics']), referenceId: Id.schema, referenceKey: z.string().max(160).optional() });
export const conclusionsInput = assessmentInput.extend({ conclusions: z.array(z.object({ factor: code, level: text, basis: text, evidenceIds: z.array(Id.schema).min(1).max(40) }).strict()).min(1).max(50) });
export const summaryInput = assessmentInput.extend({ text, actionIds: z.array(Id.schema).max(50).optional() });

export function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) rule('psychosocial_input', 'invalid_input');
  return result.data;
}
