import { useQuantityFormat } from '../../../kernel/quantities';
import { useTimeFormat } from '../../../kernel/time';
import type { InputLine } from './types';

/** The same description on the run's Inputs tab and in a person's current and previous runs. */
export function useInputLineDescription() {
  const { t, locale } = useI18n();
  const dates = useTimeFormat();
  const format = useQuantityFormat();
  const money = (amount: string, currency?: string | null) => {
    // Database scale pads both money and contractual prices; retain meaningful extra precision.
    const decimal = amount.includes('.') ? amount.replace(/0+$/, '').replace(/\.$/, '') : amount;
    return currency
      ? format.money({ amount: decimal, currency })
      : new Intl.NumberFormat(locale.value, { maximumFractionDigits: 20 }).format(decimal as `${number}`);
  };

  return (line: InputLine): string => {
    const parts: string[] = [];
    if (line.quantity) parts.push(`${line.quantity} ${line.unit ? t(`huvela.payroll.units.${line.unit}`) : ''}`.trim());
    if (line.from && line.to) parts.push(t('huvela.payroll.inputs.segment', { from: dates.date(line.from), to: dates.date(line.to) }));
    if (line.referenceAmount != null) parts.push(t('huvela.payroll.inputs.rate', {
      amount: money(line.referenceAmount, line.referenceCurrency),
      unit: line.referenceUnit ? t(`huvela.pay.base.units.${line.referenceUnit}`) : '',
    }));
    if (line.amount != null) parts.push(money(line.amount, line.currency));
    return parts.join(' · ');
  };
}
