/**
 * Client entry point of the `time` kernel module: formatting local dates, instants and times of
 * day in the user's locale. Never imports `server/` (ADR 0010).
 *
 * In a component: `const format = useTimeFormat();` then `format.date(row.effectiveOn)`,
 * `format.instant(row.punchedAt, { timeZone: row.zone })`, `format.time(row.start)`. The pure
 * functions are exported for code that has a locale already.
 */
import { formatInstant, formatLocalDate, formatLocalTime } from './format';

export { formatInstant, formatLocalDate, formatLocalTime } from './format';

/** Formatters bound to the current UI locale (its BCP 47 tag, such as `pt-BR`). */
export function useTimeFormat() {
  const { locale, localeProperties } = useI18n();
  const tag = () => localeProperties.value.language ?? locale.value;
  return {
    date: (date: string, options?: Parameters<typeof formatLocalDate>[2]) => formatLocalDate(date, tag(), options),
    instant: (instant: string, options?: Parameters<typeof formatInstant>[2]) => formatInstant(instant, tag(), options),
    time: (time: string, options?: Parameters<typeof formatLocalTime>[2]) => formatLocalTime(time, tag(), options),
  };
}
