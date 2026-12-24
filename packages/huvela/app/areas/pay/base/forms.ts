/**
 * The schedule form's state, client schema and body, pure (no Vue or Nuxt import).
 */
import { z } from 'zod';
import { PAYMENT_RULES, type PayScheduleInput, type PayScheduleRow, type PaymentRule, SCHEDULE_FREQUENCIES, type ScheduleFrequency } from './types';

export interface ScheduleState {
  legalEntityId: string;
  name: string;
  frequency: ScheduleFrequency;
  paymentRule: PaymentRule;
  paymentOffset: number;
  cutOffDays: number;
  isDefault: boolean;
  activeFrom: string;
  anchorDate: string;
}

export const scheduleSchema = z.object({
  legalEntityId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  paymentRule: z.enum(PAYMENT_RULES),
  paymentOffset: z.number().int().min(0).max(31),
  cutOffDays: z.number().int().min(0).max(31),
  isDefault: z.boolean(),
  activeFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  anchorDate: z.string(),
});

/** The form's starting state: the schedule's values, or a monthly schedule paid on the period's last day. */
export function scheduleState(schedule: PayScheduleRow | null, defaults: { legalEntityId: string; today: string }): ScheduleState {
  return {
    legalEntityId: schedule?.legalEntityId ?? defaults.legalEntityId,
    name: schedule?.name ?? '',
    frequency: schedule?.frequency ?? 'monthly',
    paymentRule: schedule?.paymentRule ?? 'period_end',
    paymentOffset: schedule?.paymentOffset ?? 0,
    cutOffDays: schedule?.cutOffDays ?? 5,
    isDefault: schedule?.isDefault ?? false,
    activeFrom: schedule?.activeFrom ?? defaults.today,
    anchorDate: schedule?.anchorDate ?? '',
  };
}

/** The body the routes take. */
export function scheduleInput(state: ScheduleState): PayScheduleInput {
  return {
    legalEntityId: state.legalEntityId,
    name: state.name.trim(),
    frequency: state.frequency,
    anchorDate: state.anchorDate || null,
    paymentRule: state.paymentRule,
    paymentOffset: state.paymentRule === 'period_end' ? 0 : state.paymentOffset,
    cutOffDays: state.cutOffDays,
    isDefault: state.isDefault,
    activeFrom: state.activeFrom,
    activeUntil: null,
  };
}
