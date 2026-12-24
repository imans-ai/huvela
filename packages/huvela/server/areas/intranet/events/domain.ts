import { HuvelaError } from '../../../kernel/errors';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import type { frequencies } from './schema';

export function refuseEvent(code: 'no_access' | 'domain_rule_violated' | 'invalid_input', rule: string): HuvelaError {
  return new HuvelaError(code, { i18nKey: `huvela.intranet.events.errors.${rule}`, message: `intranet events: ${rule}`, details: { rule } });
}

export type TimingInput
  = | { readonly zone: string; readonly startsAt: string; readonly endsAt: string }
    | { readonly zone: string; readonly startsLocal: string; readonly endsLocal: string }
    | { readonly zone: string; readonly from: string; readonly to: string };

export function timingOf(input: TimingInput) {
  const zone = TimeZone.parse(input.zone);
  const allDay = 'from' in input;
  const local = (value: string) => Instant.fromLocal(LocalDate.parse(value.slice(0, 10)), LocalTime.parse(value.slice(11)), zone, 'reject');
  const startsAt = allDay ? Instant.startOfDay(LocalDate.parse(input.from), zone) : 'startsLocal' in input ? local(input.startsLocal) : Instant.parse(input.startsAt);
  const endsAt = allDay ? Instant.startOfDay(LocalDate.parse(input.to), zone) : 'endsLocal' in input ? local(input.endsLocal) : Instant.parse(input.endsAt);
  if (!Instant.isBefore(startsAt, endsAt)) throw refuseEvent('invalid_input', 'invalid_timing');
  return { zone, allDay, startsAt, endsAt };
}

export type Timing = ReturnType<typeof timingOf>;
export type Frequency = (typeof frequencies)[number];

/** Preserve wall-clock times across DST; month steps are anchored to the original day. */
export function shiftTiming(timing: Timing, shift: (date: LocalDate) => LocalDate): Timing {
  const move = (instant: Instant) => {
    const { date, time } = Instant.inZone(instant, timing.zone);
    const next = shift(date);
    if (next === date) return instant;
    return timing.allDay ? Instant.startOfDay(next, timing.zone) : Instant.fromLocal(next, time, timing.zone);
  };
  const startsAt = move(timing.startsAt);
  const endsAt = move(timing.endsAt);
  if (!Instant.isBefore(startsAt, endsAt)) throw refuseEvent('invalid_input', 'invalid_timing');
  return { ...timing, startsAt, endsAt };
}

export function occurrences(timing: Timing, frequency: Frequency, until: LocalDate): Timing[] {
  const start = Instant.inZone(timing.startsAt, timing.zone).date;
  if (until < start || until > LocalDate.addMonths(start, 12)) throw refuseEvent('invalid_input', 'series_limit');
  const items = [timing];
  for (let index = 1; index <= 52; index++) {
    const next = frequency === 'monthly' ? LocalDate.addMonths(start, index) : LocalDate.addDays(start, index * (frequency === 'weekly' ? 7 : 1));
    if (next > until) break;
    if (index === 52) throw refuseEvent('invalid_input', 'series_limit');
    items.push(shiftTiming(timing, day => LocalDate.addDays(day, LocalDate.daysBetween(start, next))));
  }
  return items;
}
