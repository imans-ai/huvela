/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * rules (frequencies the pack allows, the Legal Entity, dates) are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { PAYMENT_RULES, SCHEDULE_FREQUENCIES } from './domain/base-pay';

export const scheduleList = z.object({
  legalEntityId: Id.schema.optional(),
  includeInactive: z.coerce.boolean().optional(),
});

export const scheduleInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  name: z.string().trim().min(1).max(80),
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  anchorDate: LocalDate.schema.nullish(),
  paymentRule: z.enum(PAYMENT_RULES),
  paymentOffset: z.number().int().min(0).max(31).nullish(),
  cutOffDays: z.number().int().min(0).max(31).nullish(),
  isDefault: z.boolean().nullish(),
  activeFrom: LocalDate.schema,
  activeUntil: LocalDate.schema.nullish(),
});

/** A change: the schedule's id comes from the path. */
export const scheduleChange = scheduleInput.extend({ payScheduleId: Id.schema }).transform(({ payScheduleId, ...rest }) => ({ ...rest, id: payScheduleId }));

export const periodsQuery = z.object({
  payScheduleId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema,
});

export const personRef = z.object({ personId: Id.schema });

export const noInput = z.object({}).strict();
