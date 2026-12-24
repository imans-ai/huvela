/**
 * What Brazilian law says about a Working-time Arrangement: the `br` implementation of
 * `validateArrangement`, pure. It inspects whole cycles, not averages alone, and answers findings
 * `block` (the Movement is refused), `warn` or `info` (shown on the Time tab).
 *
 * Sources: the articles named below (limits, rest, 12x36, art. 62, apprentices and interns,
 * exception mode); not legal advice.
 *
 * - CLT art. 74 §4: `exception` mode needs a written individual agreement, an ACT or a CCT (block).
 * - CLT art. 59-A: a 12x36 cycle needs a regime basis (block).
 * - CLT art. 62: `exempt` without a basis warns (a hypothesis plus its annotation, never a job
 *   title); under art. 62 II the function bonus must be at least 40% of the salary: below it warns,
 *   unknown (until `pay` exposes it) is noted.
 * - CLT art. 58 and 59: a day above the standard plus the overtime limit, a week above the
 *   standard, a schedule that differs from the contracted hours by an hour or more, contracted hours
 *   above the standard: warnings.
 * - Lei 11.788 art. 10 (interns: 6 hours a day, 30 a week) and CLT art. 432 (apprentices: 6 hours
 *   a day): warnings.
 * - CLT art. 66 across a change of schedule, when the transition is known: a warning.
 *
 * Parameter values come from the relationship's resolution when they resolved, else from the
 * pack's own values here (a hire resolves none: the relationship is still a draft).
 */
import type { ArrangementCheck, ArrangementFinding, ParameterValues, ShiftTemplateContent, WorkSegment } from '../../../../areas/worktime';
import { Instant, LocalTime } from '../../../../kernel/time';

const HOUR = 3600;
/** CLT art. 58: eight hours a day; art. 59: two hours of overtime; CF art. 7º XIII: 44 a week; art. 66: eleven hours of rest. */
const DEFAULTS = {
  daily: 8 * HOUR,
  dailyOvertime: 2 * HOUR,
  weekly: 44 * HOUR,
  rest: 11 * HOUR,
} as const;
/** CLT art. 62 II: the function bonus of a manager is at least 40% of the salary. */
const FUNCTION_BONUS_MIN = 0.4;
/** Lei 11.788 art. 10 and CLT art. 432. */
const INTERN_DAILY = 6 * HOUR;
const INTERN_WEEKLY = 30 * HOUR;
const APPRENTICE_DAILY = 6 * HOUR;
const TWELVE_HOURS = 12 * HOUR;

/** The parameters the check reads when they resolve. */
export const BR_ARRANGEMENT_PARAMETERS = [
  'worktime.daily_hours_standard',
  'worktime.weekly_hours_standard',
  'worktime.daily_overtime_max',
  'worktime.rest_between_shifts_min',
] as const;

function number(parameters: ParameterValues, key: string, fallback: number): number {
  const value = parameters.values[key];
  return typeof value === 'number' ? value : fallback;
}

const wall = (value: { readonly day: 0 | 1; readonly time: LocalTime }) => value.day * 86_400 + LocalTime.secondOfDay(value.time);

/** The span of a template's work segments, from its first start to its last end. */
function workSpan(template: ShiftTemplateContent): number {
  const works = template.segments.filter((segment): segment is WorkSegment => segment.kind === 'work');
  if (works.length === 0) return 0;
  return Math.max(...works.map(segment => wall(segment.to))) - Math.min(...works.map(segment => wall(segment.from)));
}

/** The contractual seconds of a template: work, plus paid breaks between work, minus unpaid breaks placed nowhere. */
function contractual(template: ShiftTemplateContent): number {
  let total = template.segments.reduce((sum, segment) => (segment.kind === 'work' ? sum + wall(segment.to) - wall(segment.from) : sum), 0);
  for (const segment of template.segments) {
    if (segment.kind !== 'break') continue;
    const fixed = segment.from !== null && segment.to !== null;
    if (fixed && segment.paid) total += segment.durationSeconds;
    if (!fixed && !segment.paid) total -= segment.durationSeconds;
  }
  return Math.max(0, total);
}

/** Whether a schedule is a 12x36 cycle: two days, one worked over at least twelve hours and one of rest. */
export function isTwelveThirtySix(check: Pick<ArrangementCheck, 'schedule' | 'templates'>): boolean {
  const content = check.schedule.content;
  if (content.kind !== 'pattern' || content.cycle.length !== 2) return false;
  const worked = content.cycle.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  if (worked.length !== 1) return false;
  const template = check.templates.get(worked[0]!);
  return template !== undefined && workSpan(template) >= TWELVE_HOURS;
}

/** The longest contractual day of a schedule's cycle, in seconds. */
function longestDay(check: ArrangementCheck): number {
  const content = check.schedule.content;
  if (content.kind === 'flexible') return Math.max(0, ...content.targets);
  if (content.kind !== 'pattern') return 0;
  return Math.max(0, ...content.cycle.map((entry) => {
    const template = entry === null ? undefined : check.templates.get(entry);
    return template ? contractual(template) : 0;
  }));
}

export function validateArrangement(check: ArrangementCheck, parameters: ParameterValues): ArrangementFinding[] {
  const out: ArrangementFinding[] = [];
  const daily = number(parameters, 'worktime.daily_hours_standard', DEFAULTS.daily);
  const dailyOvertime = number(parameters, 'worktime.daily_overtime_max', DEFAULTS.dailyOvertime);
  const weekly = number(parameters, 'worktime.weekly_hours_standard', DEFAULTS.weekly);
  const rest = number(parameters, 'worktime.rest_between_shifts_min', DEFAULTS.rest);

  if (check.controlMode === 'exception' && !check.controlBasis) out.push({ code: 'exception_without_basis', severity: 'block', field: ['controlBasis'] });
  if (check.controlMode === 'exempt') {
    if (!check.controlBasis) out.push({ code: 'control_basis_missing', severity: 'warn', field: ['controlBasis'] });
    else if (check.controlBasis.reasonCode === 'art62_ii') {
      if (check.functionBonus === null) out.push({ code: 'function_bonus_unknown', severity: 'info', field: ['controlBasis'] });
      else if (Number(check.functionBonus.fraction) < FUNCTION_BONUS_MIN) {
        out.push({ code: 'function_bonus_below', severity: 'warn', field: ['controlBasis'], params: { fraction: check.functionBonus.fraction } });
      }
    }
  }

  const twelveThirtySix = isTwelveThirtySix(check);
  if (twelveThirtySix && !check.regimeBasis) out.push({ code: 'regime_basis_required', severity: 'block', field: ['regimeBasis'] });
  const longest = longestDay(check);
  if (!twelveThirtySix && longest > daily + dailyOvertime) {
    out.push({ code: 'daily_limit_exceeded', severity: 'warn', field: ['scheduleId'], params: { seconds: longest, limit: daily + dailyOvertime } });
  }
  const scheduled = check.schedule.weeklySeconds;
  if (scheduled !== null && scheduled > weekly && !twelveThirtySix) {
    out.push({ code: 'schedule_exceeds_limit', severity: 'warn', field: ['scheduleId'], params: { seconds: scheduled, limit: weekly } });
  }
  const contracted = check.contract.weeklySeconds;
  if (contracted !== null && scheduled !== null && Math.abs(contracted - scheduled) >= HOUR) {
    out.push({ code: 'contract_mismatch', severity: 'warn', field: ['scheduleId'], params: { schedule: scheduled, contract: contracted } });
  }
  if (contracted !== null && contracted > weekly) out.push({ code: 'contract_above_statutory', severity: 'warn', field: [], params: { seconds: contracted, limit: weekly } });
  if (check.contract.kind === 'intern' && (longest > INTERN_DAILY || (scheduled ?? 0) > INTERN_WEEKLY)) out.push({ code: 'intern_limit', severity: 'warn', field: ['scheduleId'] });
  if (check.contract.subtype === 'apprenticeship' && longest > APPRENTICE_DAILY) out.push({ code: 'apprentice_limit', severity: 'warn', field: ['scheduleId'] });
  if (check.transition) {
    const gap = Math.round(Instant.durationBetween(check.transition.lastEnd, check.transition.firstStart).toSeconds());
    if (gap < rest) out.push({ code: 'transition_rest_short', severity: 'warn', field: [], params: { seconds: gap, minimum: rest } });
  }
  return out;
}
