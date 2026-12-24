/**
 * The golden cases of the Brazilian classification (`../cases/classification-cases.ts`), each run
 * through the core's stages and the `br` pack's classification as one Operational Day, with the
 * parameters of the dataset `worktime.limits` 2026.1. Each case cites its legal
 * basis; the ones marked `pendingValidation` follow a reading that needs specialist validation. Not
 * legal advice.
 */
import { describe, expect, it } from 'vitest';
import type { ExpectedDay, ExpectedSegment } from '../../../server/areas/worktime/arrangements/domain/expected';
import { classifyOperationalDay } from '../../../server/areas/worktime/results/domain/day';
import type { Mark } from '../../../server/areas/worktime/results/domain/types';
import type { Id } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import { CLASSIFICATION_CASES, type ClassificationCase, DEFAULT_PARAMETERS, type WallInterval } from '../../../server/packs/br/worktime/cases/classification-cases';
import { brWorktimeClassification } from '../../../server/packs/br/worktime/classification';

const ZONE = TimeZone.parse('America/Sao_Paulo');
const RELATIONSHIP = '00000000-0000-4000-8000-0000000000aa' as Id;

const instant = (date: string, time: string, nextDay = false) =>
  Instant.fromLocal(LocalDate.addDays(LocalDate.parse(date), nextDay ? 1 : 0), LocalTime.parse(time), ZONE, 'compatible');

const span = (date: string, item: WallInterval) => ({ from: instant(date, item.from), to: instant(date, item.to, item.toDay === 1) });

function expectedOf(item: ClassificationCase): ExpectedDay {
  const segment = (kind: 'work' | 'break', wall: WallInterval): ExpectedSegment => ({ kind, ...span(item.date, wall), paid: kind === 'work', recording: kind === 'break' ? 'punched' : null, location: null });
  const segments = [...item.expected.work.map(wall => segment('work', wall)), ...item.expected.unpaidBreaks.map(wall => segment('break', wall))]
    .sort((a, b) => Instant.compare(a.from, b.from));
  const work = segments.filter(entry => entry.kind === 'work');
  return {
    relationshipId: RELATIONSHIP,
    date: LocalDate.parse(item.date),
    state: 'known',
    reason: null,
    kind: item.expected.kind,
    controlMode: 'punch',
    zone: ZONE,
    segments,
    floatingBreaks: [],
    punchWindow: work.length > 0 ? { from: Instant.minus(work[0]!.from, Duration.hours(2)), to: work.at(-1)!.to } : null,
    coreWindow: null,
    contractualSeconds: item.expected.remainingSeconds,
    excused: [],
    excusedSeconds: 0,
    remainingSeconds: item.expected.remainingSeconds,
    holiday: null,
    holidayWorkExpected: false,
    flexible: false,
    provenance: [],
    pins: { arrangementRowId: null, scheduleVersionId: null, templateVersionId: null, rosterVersionId: null, calendarVersions: [], absenceRefs: [] },
  };
}

function marksOf(item: ClassificationCase): Mark[] {
  return item.worked.flatMap((wall, index) => {
    const { from, to } = span(item.date, wall);
    return [
      { id: `m${index}a`, at: from, source: 'original' as const, journalId: null, recorderId: null, direction: null, dayHint: null, annotations: [] },
      { id: `m${index}b`, at: to, source: 'original' as const, journalId: null, recorderId: null, direction: null, dayHint: null, annotations: [] },
    ];
  });
}

function run(item: ClassificationCase) {
  const port = brWorktimeClassification.implementation;
  return classifyOperationalDay({
    relationshipId: RELATIONSHIP,
    date: LocalDate.parse(item.date),
    expected: expectedOf(item),
    marks: [...port.normalise(marksOf(item))],
    declared: [],
    contract: { kind: 'employee', category: null, subtype: null, weeklySeconds: 44 * 3600 },
    basis: { control: true, regime: true },
    neighbours: { previousWorkEnd: item.previousWorkEnd ? instant(item.previousWorkEnd.date, item.previousWorkEnd.time) : null, consecutiveWorkedDaysBefore: 0 },
    settled: true,
    port,
    parameters: { values: { ...DEFAULT_PARAMETERS, ...item.parameters }, unresolved: [] },
    justified: new Set(),
    pending: [],
    contributed: [],
    marksSeen: '',
  });
}

describe('the Brazilian classification, golden cases', () => {
  it.each(CLASSIFICATION_CASES.map(item => [item.id, item] as const))('%s', (_id, item) => {
    expect(item.cites).toMatch(/CLT|Lei |Súmula|CCT/);
    const day = run(item);
    expect(day.quantities).toMatchObject(item.expect.quantities);
    expect(day.findings.map(finding => finding.kind).sort()).toEqual([...item.expect.findings].sort());
    expect(day.state).toBe('complete');
  });

  it('marks the cases that follow a reading awaiting specialist validation', () => {
    const pending = CLASSIFICATION_CASES.filter(item => item.pendingValidation);
    expect(pending.map(item => item.id)).toEqual(['night-extension']);
    expect(pending[0]!.pendingValidation).toMatch(/seven-hour night shift/);
  });

  it('counts every worked second once in the partition, the reduced night hour as an overlay', () => {
    for (const item of CLASSIFICATION_CASES) {
      const day = run(item);
      const partition = ['regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;
      const worked = day.worked.reduce((sum, entry) => sum + Instant.durationBetween(entry.from, entry.to).toSeconds(), 0);
      expect(partition.reduce((sum, kind) => sum + (day.quantities[kind] ?? 0), 0), item.id).toBe(worked);
    }
  });
});
