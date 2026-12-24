import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { controlLevels } from '../occurrences/domain';

export const safetyCorrection = z.strictObject({
  ownerPersonId: Id.schema, dueOn: LocalDate.schema, controlLevel: z.enum(controlLevels), exposureGroupId: Id.schema.optional(),
  verification: z.strictObject({ required: z.boolean(), afterDays: z.number().int().min(0).max(3650) }).optional(),
});
