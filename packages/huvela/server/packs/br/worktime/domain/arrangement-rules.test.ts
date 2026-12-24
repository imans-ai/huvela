/**
 * The Brazilian checks of a Working-time Arrangement, by level (block, warn, info). Sources:
 * CLT arts. 58 to 75.
 */
import { describe, expect, it } from 'vitest';
import type { ArrangementCheck, ShiftTemplateContent } from '../../../../areas/worktime';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, LocalTime } from '../../../../kernel/time';
import { isTwelveThirtySix, validateArrangement } from './arrangement-rules';

const at = (time: string) => ({ day: 0 as const, time: LocalTime.parse(time) });
const seconds = (from: string, to: string) => LocalTime.secondOfDay(LocalTime.parse(to)) - LocalTime.secondOfDay(LocalTime.parse(from));
const shift = (from: string, to: string): ShiftTemplateContent => ({
  segments: [{ kind: 'work', from: at(from), to: at(to) }],
  attribution: 'start_date',
  punchWindow: { leadSeconds: 0, lagSeconds: 0 },
  holidayTreatment: 'off',
});
const T = 'template' as Id;
const NONE = { values: {}, unresolved: [] };

/** A pattern of `cycle` over one template of `from`–`to`, with its average week. */
function check(over: Partial<ArrangementCheck> = {}, hours: readonly [string, string] = ['08:00', '16:00'], cycle: readonly (Id | null)[] = [T, T, T, T, T, null, null]): ArrangementCheck {
  const worked = cycle.filter(entry => entry !== null).length;
  return {
    date: LocalDate.parse('2026-11-14'),
    controlMode: 'punch',
    controlBasis: null,
    regimeBasis: null,
    schedule: { content: { kind: 'pattern', cycle }, weeklySeconds: Math.round(worked * seconds(hours[0], hours[1]) * 7 / cycle.length) },
    templates: new Map([[T, shift(hours[0], hours[1])]]),
    contract: { kind: 'employee', category: '101', subtype: null, weeklySeconds: null },
    transition: null,
    functionBonus: null,
    ...over,
  };
}

const codes = (input: ArrangementCheck, parameters = NONE) => validateArrangement(input, parameters).map(finding => [finding.code, finding.severity]);

describe('the Brazilian checks of an Arrangement', () => {
  it('finds nothing in a 40-hour week of punched days', () => {
    expect(codes(check())).toEqual([]);
  });

  it('blocks exception recording without a basis (CLT art. 74 §4) and accepts it with one', () => {
    expect(codes(check({ controlMode: 'exception' }))).toEqual([['exception_without_basis', 'block']]);
    expect(codes(check({ controlMode: 'exception', controlBasis: { kind: 'agreement_clause', reasonCode: 'art74_4' } }))).toEqual([]);
  });

  it('blocks a 12x36 cycle without a regime basis (CLT art. 59-A), and does not count its long day against the daily limit', () => {
    const twelve = check({}, ['07:00', '19:00'], [T, null]);
    expect(isTwelveThirtySix(twelve)).toBe(true);
    expect(codes(twelve)).toEqual([['regime_basis_required', 'block']]);
    expect(codes({ ...twelve, regimeBasis: { kind: 'acceptance', reasonCode: null } })).toEqual([]);
  });

  it('warns about an exemption without evidence, and checks the function bonus of art. 62 II', () => {
    expect(codes(check({ controlMode: 'exempt' }))).toEqual([['control_basis_missing', 'warn']]);
    const manager = { controlMode: 'exempt' as const, controlBasis: { kind: 'document', reasonCode: 'art62_ii' } };
    expect(codes(check(manager))).toEqual([['function_bonus_unknown', 'info']]);
    expect(codes(check({ ...manager, functionBonus: { fraction: '0.3' } }))).toEqual([['function_bonus_below', 'warn']]);
    expect(codes(check({ ...manager, functionBonus: { fraction: '0.4' } }))).toEqual([]);
  });

  it('warns about a day above the daily limit with overtime and a week above the standard', () => {
    expect(codes(check({}, ['06:00', '17:00']))).toEqual([['daily_limit_exceeded', 'warn'], ['schedule_exceeds_limit', 'warn']]);
  });

  it('reads the limits from the resolved parameters when they resolve', () => {
    const relaxed = { values: { 'worktime.daily_hours_standard': 9 * 3600, 'worktime.weekly_hours_standard': 56 * 3600 }, unresolved: [] };
    expect(codes(check({}, ['06:00', '17:00']), relaxed)).toEqual([]);
  });

  it('warns about a schedule an hour or more away from the contracted hours, and contracted hours above the law', () => {
    expect(codes(check({ contract: { kind: 'employee', category: '101', subtype: null, weeklySeconds: 44 * 3600 } }))).toEqual([['contract_mismatch', 'warn']]);
    expect(codes(check({ contract: { kind: 'employee', category: '101', subtype: null, weeklySeconds: 48 * 3600 } }))).toEqual([['contract_mismatch', 'warn'], ['contract_above_statutory', 'warn']]);
  });

  it('warns about an intern above 6 hours a day (Lei 11.788) and an apprentice above 6 hours a day (CLT art. 432)', () => {
    expect(codes(check({ contract: { kind: 'intern', category: '901', subtype: 'internship', weeklySeconds: null } }))).toEqual([['intern_limit', 'warn']]);
    expect(codes(check({ contract: { kind: 'employee', category: '103', subtype: 'apprenticeship', weeklySeconds: null } }))).toEqual([['apprentice_limit', 'warn']]);
    expect(codes(check({ contract: { kind: 'intern', category: '901', subtype: 'internship', weeklySeconds: null } }, ['08:00', '14:00']))).toEqual([]);
  });

  it('warns about too little rest across a change of schedule (CLT art. 66)', () => {
    const transition = { lastEnd: Instant.parse('2026-11-13T22:00:00.000Z'), firstStart: Instant.parse('2026-11-14T06:00:00.000Z') };
    expect(validateArrangement(check({ transition }), NONE)).toEqual([{ code: 'transition_rest_short', severity: 'warn', field: [], params: { seconds: 8 * 3600, minimum: 11 * 3600 } }]);
  });
});
