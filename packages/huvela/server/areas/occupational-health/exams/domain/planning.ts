import { LocalDate } from '../../../../kernel/time';

export function periodicDeadline(anchor: LocalDate, intervals: readonly number[]): LocalDate | null {
  return intervals.length ? LocalDate.addMonths(anchor, Math.min(...intervals)) : null;
}
