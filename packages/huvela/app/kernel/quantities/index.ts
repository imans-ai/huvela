/**
 * Client entry point of the `quantities` kernel module: formatting money, rates and durations
 * in the user's locale. Never imports `server/` (ADR 0010).
 *
 * In a component: `const format = useQuantityFormat();` then `format.money(row.salary)`,
 * `format.rate(row.rate)`, `format.duration(row.seconds)`. The pure functions are exported for
 * code that has a locale already.
 */
import { formatDuration, formatMoney, formatRate, type MoneyValue } from './format';

export { formatDuration, formatMoney, formatRate } from './format';
export type { MoneyValue } from './format';

/** Formatters bound to the current UI locale (its BCP 47 tag, such as `pt-BR`). */
export function useQuantityFormat() {
  const { locale, localeProperties } = useI18n();
  const tag = () => localeProperties.value.language ?? locale.value;
  return {
    money: (value: MoneyValue, options?: Parameters<typeof formatMoney>[2]) => formatMoney(value, tag(), options),
    rate: (fraction: string) => formatRate(fraction, tag()),
    duration: (seconds: number, options?: Parameters<typeof formatDuration>[2]) => formatDuration(seconds, tag(), options),
  };
}
