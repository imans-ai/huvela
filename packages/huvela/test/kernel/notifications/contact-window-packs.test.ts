/**
 * Golden cases of the `notifications.contactWindow` port in the `br` and `generic` packs (ADR
 * 0145): the default working window, whether the Organization may relax the rule and whether an
 * urgent type may break it, and the next opening it gives. Pure: the packs' policies and the
 * module's domain, no database. Not legal advice.
 */
import { describe, expect, it } from 'vitest';
import { type ContactWindow, type SourcedInterval, decideWindow, intervalsOn } from '../../../server/kernel/notifications/domain/contact-window';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { brContactWindow } from '../../../server/packs/br/notifications';
import { genericContactWindow } from '../../../server/packs/generic/notifications';

const ON = LocalDate.parse('2026-11-16');

/** The window at `at` from a pack's default alone, read over the fortnight around it in `zone`. */
function windowAt(policy: ReturnType<typeof brContactWindow.implementation.policy>, zone: TimeZone, at: string): ContactWindow {
  const instant = Instant.parse(at);
  const local = Instant.inZone(instant, zone).date;
  const intervals: SourcedInterval[] = [];
  for (let offset = -1; offset <= 14; offset += 1) {
    intervals.push(...intervalsOn(policy.defaultWindow, LocalDate.addDays(local, offset), zone).map(interval => ({ ...interval, source: 'pack_default' as const })));
  }
  return decideWindow(instant, intervals, { withheld: false, consulted: ['pack_default'] });
}

describe('br contact window golden cases', () => {
  const policy = brContactWindow.implementation.policy(ON);
  const saoPaulo = TimeZone.parse('America/Sao_Paulo');

  it('is on, relaxable by the Organization, broken by an urgent type, citing Súmula 428 and CLT art. 4', () => {
    // Source: TST Súmula 428 (a device alone is not on-call time, required availability is) and CLT
    // art. 4 (time at the employer's disposal).
    expect(policy).toMatchObject({ relaxable: true, urgentMayBreak: true, source: expect.stringContaining('Súmula 428') });
    expect(brContactWindow.coverage.level).toBe('supported');
  });

  it('holds an announcement published at 23:00 on a Monday in São Paulo until 08:00 on Tuesday', () => {
    expect(windowAt(policy, saoPaulo, '2026-11-17T02:00:00Z')).toEqual({ open: false, nextOpensAt: Instant.parse('2026-11-17T11:00:00Z'), source: 'pack_default' });
  });

  it('holds one sent at 19:00 on a Friday until 08:00 on Monday, and lets one at 17:59 through', () => {
    expect(windowAt(policy, saoPaulo, '2026-11-20T22:00:00Z')).toEqual({ open: false, nextOpensAt: Instant.parse('2026-11-23T11:00:00Z'), source: 'pack_default' });
    expect(windowAt(policy, saoPaulo, '2026-11-20T20:59:00Z')).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
  });

  it('reads the window in the relationship\'s zone: 08:00 in Manaus is an hour after 08:00 in São Paulo', () => {
    expect(windowAt(policy, TimeZone.parse('America/Manaus'), '2026-11-16T11:30:00Z')).toEqual({ open: false, nextOpensAt: Instant.parse('2026-11-16T12:00:00Z'), source: 'pack_default' });
  });
});

describe('generic contact window golden cases', () => {
  const policy = genericContactWindow.implementation.policy(ON);
  const lisbon = TimeZone.parse('Europe/Lisbon');

  it('is on, relaxable by the Organization and broken by an urgent type', () => {
    expect(policy).toMatchObject({ relaxable: true, urgentMayBreak: true });
    expect(policy.defaultWindow.map(span => `${span.day} ${span.from}-${span.to}`)).toEqual([1, 2, 3, 4, 5].map(weekday => `${weekday} 08:00:00-18:00:00`));
  });

  it('holds a message sent in Lisbon at 19:00 on Friday 27 March 2026 until 08:00 on Monday, after the clocks moved forward', () => {
    // Summer time starts in Lisbon on Sunday 29 March 2026: Monday 08:00 is 07:00 UTC, not 08:00.
    expect(windowAt(policy, lisbon, '2026-03-27T19:00:00Z')).toEqual({ open: false, nextOpensAt: Instant.parse('2026-03-30T07:00:00Z'), source: 'pack_default' });
  });

  it('is open at 10:00 on a Monday in Lisbon in winter', () => {
    expect(windowAt(policy, lisbon, '2026-11-16T10:00:00Z')).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
  });
});
