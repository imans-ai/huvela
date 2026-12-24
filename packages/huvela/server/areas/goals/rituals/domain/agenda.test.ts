import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { agendaReasons } from './agenda';

it('keeps all applicable agenda reasons and does not mark overdue goals as closing soon', () => {
  const heldOn = LocalDate.parse('2026-11-14');
  expect(agendaReasons({ heldOn, dueOn: LocalDate.addDays(heldOn, 7), status: 'off_track', stale: true, revised: true, dependency: true })).toEqual(['off_track', 'stale', 'revised', 'dependency', 'closing_soon']);
  expect(agendaReasons({ heldOn, dueOn: LocalDate.addDays(heldOn, -1), status: 'on_track' })).toEqual([]);
});
