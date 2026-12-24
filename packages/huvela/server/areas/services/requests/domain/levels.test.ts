import { describe, expect, it } from 'vitest';
import { Instant, LocalDate, TimeZone } from '../../../../kernel/time';
import { targetDates } from './levels';

const at = Instant.parse;
const zone = TimeZone.parse('America/Sao_Paulo');
const businessDay = (date: LocalDate) => LocalDate.dayOfWeek(date) <= 5 && date !== '2026-11-20';

describe('Service Level Targets', () => {
  it('uses the Desk date and skips holidays, weekends and paused resolution days', async () => {
    // Still Thursday in São Paulo; Friday is a holiday. The requester waits through Tuesday.
    const start = at('2026-11-20T01:00Z');
    const dates = await targetDates({ start, firstResponseDays: 1, resolutionDays: 2, zone, businessDay,
      pauses: [{ from: at('2026-11-23T15:00Z'), until: at('2026-11-25T15:00Z') }],
    });
    expect(dates).toEqual({ firstResponse: '2026-11-23', resolution: '2026-11-26' });
  });

  it('does not hide a missed target when a pause starts after the local deadline', async () => {
    const start = at('2026-11-23T14:00Z');
    await expect(targetDates({ start, firstResponseDays: null, resolutionDays: 1, zone, businessDay,
      pauses: [{ from: at('2026-11-25T03:00Z'), until: null }],
    })).resolves.toEqual({ firstResponse: null, resolution: '2026-11-24' });
  });

  it('charges elapsed days on the departing Desk calendar before taking the destination calendar', async () => {
    const dates = await targetDates({
      start: at('2026-11-19T14:00Z'), firstResponseDays: 2, resolutionDays: 3, zone,
      businessDay: date => LocalDate.dayOfWeek(date) <= 5, pauses: [],
      transfers: [{ at: at('2026-11-24T15:00Z'), zone, businessDay }],
    });
    expect(dates).toEqual({ firstResponse: '2026-11-24', resolution: '2026-11-25' });
  });
});
