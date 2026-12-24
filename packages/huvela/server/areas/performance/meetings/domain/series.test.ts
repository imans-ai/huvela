import { describe, expect, it } from 'vitest';
import { LocalDate, LocalTime, TimeZone } from '../../../../kernel/time';
import { authorNotesReadable, cadenceHealthOf, canMoveMeeting, icsText, itemsToCarry, nextMeetingOn, startsActive } from './series';

const day = (text: string) => LocalDate.parse(text);

describe('nextMeetingOn', () => {
  it('plans the next Meeting by cadence, clamping a monthly one to the month end', () => {
    expect(nextMeetingOn('weekly', day('2026-03-02'))).toBe('2026-03-09');
    expect(nextMeetingOn('biweekly', day('2026-03-02'))).toBe('2026-03-16');
    expect(nextMeetingOn('monthly', day('2026-01-31'))).toBe('2026-02-28');
    expect(nextMeetingOn('none', day('2026-03-02'))).toBeNull();
  });
});

describe('startsActive', () => {
  it('starts a manager series at once and a mentor series opened by learning, and waits for the other person otherwise', () => {
    expect(startsActive('manager_report', 'command')).toBe(true);
    expect(startsActive('mentor', 'mentoring_port')).toBe(true);
    expect(startsActive('mentor', 'command')).toBe(false);
    expect(startsActive('peer', 'command')).toBe(false);
    expect(startsActive('skip_level', 'command')).toBe(false);
  });
});

describe('canMoveMeeting', () => {
  it('moves a planned Meeting to held, skipped or cancelled, and a skipped or cancelled one back to planned', () => {
    expect(canMoveMeeting('planned', 'held')).toBe(true);
    expect(canMoveMeeting('planned', 'skipped')).toBe(true);
    expect(canMoveMeeting('skipped', 'planned')).toBe(true);
    expect(canMoveMeeting('cancelled', 'planned')).toBe(true);
    expect(canMoveMeeting('held', 'planned')).toBe(false);
    expect(canMoveMeeting('held', 'skipped')).toBe(false);
    expect(canMoveMeeting('planned', 'planned')).toBe(false);
  });
});

describe('cadenceHealthOf', () => {
  const today = day('2026-06-30');
  it('reads stale after 60 days without a held Meeting, counted from the start when none was held', () => {
    expect(cadenceHealthOf({ state: 'active', since: day('2026-01-01'), lastHeldOn: day('2026-05-01'), today })).toEqual({ health: 'healthy', daysSinceHeld: 60 });
    expect(cadenceHealthOf({ state: 'active', since: day('2026-01-01'), lastHeldOn: day('2026-04-30'), today })).toEqual({ health: 'stale', daysSinceHeld: 61 });
    expect(cadenceHealthOf({ state: 'active', since: day('2026-06-01'), lastHeldOn: null, today })).toEqual({ health: 'healthy', daysSinceHeld: null });
    expect(cadenceHealthOf({ state: 'active', since: day('2026-01-01'), lastHeldOn: null, today }).health).toBe('stale');
    expect(cadenceHealthOf({ state: 'proposed', since: day('2026-01-01'), lastHeldOn: null, today }).health).toBe('not_started');
  });
});

describe('authorNotesReadable', () => {
  it('keeps the outgoing participant\'s Author Notes for 30 days after the series ends', () => {
    expect(authorNotesReadable(null, day('2026-06-30'))).toBe(true);
    expect(authorNotesReadable(day('2026-06-01'), day('2026-06-30'))).toBe(true);
    expect(authorNotesReadable(day('2026-06-01'), day('2026-07-01'))).toBe(false);
  });
});

describe('itemsToCarry', () => {
  it('carries only the report\'s open action items', () => {
    const items = [
      { id: 'a', state: 'open' as const, ownerPersonId: 'report' },
      { id: 'b', state: 'done' as const, ownerPersonId: 'report' },
      { id: 'c', state: 'open' as const, ownerPersonId: 'manager' },
    ];
    expect(itemsToCarry(items, 'report').map(item => item.id)).toEqual(['a']);
  });
});

describe('icsText', () => {
  it('writes a dated event with a generic title and a link, never content', () => {
    const text = icsText({
      uid: 'meeting-1@huvela',
      date: day('2026-03-02'),
      time: LocalTime.parse('09:30:00'),
      zone: TimeZone.parse('America/Sao_Paulo'),
      summary: '1:1',
      url: 'https://example.test/huvela/me/growth/one-on-ones/s1',
      cancelled: false,
      stamp: '20260301T120000Z',
    });
    expect(text).toContain('DTSTART;TZID=America/Sao_Paulo:20260302T093000');
    expect(text).toContain('DTEND;TZID=America/Sao_Paulo:20260302T103000');
    expect(text).toContain('SUMMARY:1:1');
    expect(text).toContain('STATUS:CONFIRMED');
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('writes an all-day event without a time, and escapes text', () => {
    const text = icsText({ uid: 'm2', date: day('2026-12-31'), time: null, zone: null, summary: 'a, b; c', url: 'u', cancelled: true, stamp: '20260301T120000Z' });
    expect(text).toContain('DTSTART;VALUE=DATE:20261231');
    expect(text).toContain('DTEND;VALUE=DATE:20270101');
    expect(text).toContain('SUMMARY:a\\, b\\; c');
    expect(text).toContain('STATUS:CANCELLED');
  });
});
