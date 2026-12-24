import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const certificationCode = z.string().regex(/^[a-z][a-z0-9_]{0,79}$/);
export const certificationInput = z.object({
  code: certificationCode,
  title: z.string().trim().min(1).max(240),
  effectiveFrom: LocalDate.schema,
  validity: z.discriminatedUnion('kind', [z.object({ kind: z.literal('none') }), z.object({ kind: z.literal('stated_on_document') }), z.object({ kind: z.literal('duration'), months: z.number().int().min(1).max(1200) })]),
  scope: z.enum(['employer', 'person']),
  refresherGraceDays: z.number().int().min(0).max(365).default(0),
  prerequisites: z.array(certificationCode).max(40).default([]),
  deliveryConstraint: z.enum(['any', 'in_person_only']).default('any'),
  requiredSigners: z.array(z.enum(['worker', 'technical_responsible'])).default(['worker']),
  absenceDays: z.number().int().min(1).optional(),
  movementTypes: z.array(z.string().min(1)).max(40).default([]),
  grants: z.array(z.object({ itemVersionId: Id.schema, kind: z.enum(['initial', 'refresher']) })).max(100).default([]),
});
export type CertificationPolicy = Omit<z.output<typeof certificationInput>, 'code' | 'effectiveFrom'>;
