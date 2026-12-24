import { LocalDate } from '../../../../kernel/time';
import type { BindingMode } from './model';
import { type ProgressLine, type ProgressReading, lineProgress, slotStart } from './progress';

/** For maintain lines the mode applies per observation slot; otherwise it applies to the whole window. */
export function indicatorProgress(line: ProgressLine, readings: readonly ProgressReading[], mode: BindingMode, on: LocalDate) {
  const groups = new Map<string, ProgressReading[]>();
  for (const reading of readings) {
    if (LocalDate.isBefore(reading.asOf, line.startsOn) || LocalDate.isAfter(reading.asOf, LocalDate.min(on, line.dueOn))) continue;
    const key = line.direction === 'maintain' ? slotStart(line.observationCadence ?? 'weekly', reading.asOf) : 'window';
    const items = groups.get(key) ?? [];
    items.push(reading);
    groups.set(key, items);
  }
  const points = [...groups.values()].flatMap((items) => {
    const ordered = items.sort((a, b) => LocalDate.compare(a.asOf, b.asOf));
    const last = ordered.at(-1);
    if (!last) return [];
    if (mode === 'latest') return [last];
    const sum = items.reduce((value, row) => value + Number(row.value), 0);
    return [{ asOf: last.asOf, value: String(mode === 'average' ? sum / items.length : sum) }];
  });
  return lineProgress(line, points, on);
}
