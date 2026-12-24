import { definePeriodOwner, defineStream } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import type { CycleRow } from '../cycles/cycles';
import { GOALS_REOPEN } from '../cycles/kinds';
import type { GoalRow } from '../plans/goals';

export const resultStream = defineStream('goals.result');
export const indicatorReadingStream = defineStream('goals.indicator_reading');
export const goalPeriods = definePeriodOwner({ owner: 'goals', reopenPermission: GOALS_REOPEN });

export function resultWatch(goal: GoalRow) {
  return { stream: resultStream.name, subjectId: goal.ownerRelationshipId ?? goal.ownerUnitId ?? goal.cycleId };
}

export function cycleInterval(cycle: CycleRow) {
  return { from: cycle.startsOn, to: LocalDate.addDays(cycle.endsOn, 1) };
}
