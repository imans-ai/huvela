/**
 * Pure wording helpers for quantities, with no Vue or Nuxt runtime import: a quantity is shown in
 * its unit with vue-i18n pluralization ("1 day", "2.5 days", "7.5 hours"), and a lot's period as a
 * date range.
 */
import type { Unit } from './types';

type Translate = (key: string, named: Record<string, unknown>, plural: number) => string;

/** "3 working days", "1 day", "7.5 hours": the count is the exact decimal, the plural form its number. */
export function quantityText(t: Translate, quantity: string, unit: Unit | null): string {
  const count = Number(quantity);
  return t(`huvela.time_off_entitlements.units.${unit ?? 'calendar_days'}`, { n: quantity }, Number.isFinite(count) ? count : 0);
}

/** Whether a decimal string is above zero. */
export const positive = (quantity: string): boolean => Number(quantity) > 0;
