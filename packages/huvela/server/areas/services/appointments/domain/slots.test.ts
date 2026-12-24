import { expect, it } from 'vitest';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../../kernel/time';
import { claimTicks, computeSlots } from './slots';

it('uses the local quarter-hour grid and excludes overlap with a buffer', () => {
  const at = Instant.parse;
  const result = computeSlots({ date: LocalDate.parse('2026-11-17'), zone: TimeZone.parse('America/Sao_Paulo'),
    start: LocalTime.parse('09:00'), end: LocalTime.parse('10:30'), minutes: 20, buffer: 10,
    busy: [{ start: at('2026-11-17T12:40Z'), end: at('2026-11-17T13:00Z') }] });
  expect(result.map(slot => slot.start)).toEqual([at('2026-11-17T12:00Z'), at('2026-11-17T13:00Z')]);
  expect(claimTicks(result[0]!.start, result[0]!.busyUntil)).toEqual([at('2026-11-17T12:00Z'), at('2026-11-17T12:15Z')]);
});

it('skips nonexistent wall-clock starts on a spring-forward day', () => {
  const result = computeSlots({ date: LocalDate.parse('2026-03-08'), zone: TimeZone.parse('America/New_York'),
    start: LocalTime.parse('02:00'), end: LocalTime.parse('03:30'), minutes: 15, buffer: 0, busy: [] });
  expect(result.map(slot => slot.start)).toEqual(['2026-03-08T07:00:00.000Z', '2026-03-08T07:15:00.000Z']);
});
