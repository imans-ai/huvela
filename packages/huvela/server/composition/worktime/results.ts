/**
 * Composition registration of operation group `results` of the `worktime` area: the group's own
 * registrations (the `worktime.classification` port, the capability `huvela.time.acknowledge`, the
 * `worktime.recompute` due work and the reactions that mark days dirty) and both packs'
 * classifications. Run at boot by `server/composition/worktime.ts`, in the group order.
 */
import { registerPortImplementation } from '../../kernel/country';
import { attendanceCorrected, attendanceRecorded, requiredTrainingAttendance } from '../../areas/learning';
import { declaredTimeStream, markDirty, registerResults } from '../../areas/worktime';
import { NO_TREATMENT, registerTreatmentSource } from '../../areas/worktime/ports';
import type { CommandContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { reportWrite } from '../../kernel/periods';
import { employmentContext } from '../../kernel/structure';
import { Instant, LocalDate } from '../../kernel/time';
import { brWorktimeClassification } from '../../packs/br/worktime';
import { genericWorktimeClassification } from '../../packs/generic/worktime';

import { register as registerTimeOff } from './time-off';
import { register as registerAnalytics } from './analytics';

async function refreshAttendance(ctx: CommandContext, data: { relationshipId: Id; trainingRecordId: Id; counts_as_work: 'required' | 'policy'; sessionDates: readonly { from: Instant; to: Instant }[]; previousDates?: readonly { from: Instant; to: Instant }[] }) {
  const dated = new Set<LocalDate>();
  for (const session of [...data.sessionDates, ...(data.previousDates ?? [])]) {
    const context = await employmentContext(ctx, { relationshipId: data.relationshipId, date: LocalDate.parse(session.from.slice(0, 10)) });
    const { zone } = context.timeZone;
    const from = Instant.inZone(session.from, zone).date;
    const to = Instant.inZone(Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(session.to) - 1), zone).date;
    for (let date = from; date <= to; date = LocalDate.addDays(date, 1)) dated.add(date);
  }
  for (const date of dated) {
    if (data.counts_as_work === 'required') await reportWrite(ctx, {
      stream: declaredTimeStream.name, subjectId: data.relationshipId, from: date, to: LocalDate.addDays(date, 1),
      cause: { kind: 'training_attendance', id: data.trainingRecordId },
    });
    await markDirty(ctx, { relationshipId: data.relationshipId, from: date, to: date, cause: 'declared_time' });
  }
}

export function register(): void {
  registerTimeOff();
  registerResults();
  registerAnalytics();
  registerTreatmentSource({
    id: 'worktime.training_attendance',
    async effects(ctx, input) {
      const byRelationship = new Map<Id, typeof NO_TREATMENT.declared>();
      const from = LocalDate.addDays(input.from, -1);
      const to = LocalDate.addDays(input.to, 1);
      for (const row of await requiredTrainingAttendance(ctx, input.relationshipIds)) {
        const intervals = row.intervals.filter(interval => interval.to.slice(0, 10) >= from && interval.from.slice(0, 10) <= to);
        if (!intervals.length) continue;
        byRelationship.set(row.relationshipId, [...(byRelationship.get(row.relationshipId) ?? []), ...intervals.map((interval, index) => ({
          ...interval, id: `${row.recordId}:${index}`, treatmentId: row.recordId,
        }))]);
      }
      return new Map([...byRelationship].map(([id, declared]) => [id, { ...NO_TREATMENT, declared }]));
    },
  });
  registerPortImplementation(brWorktimeClassification, genericWorktimeClassification);
  subscribe(attendanceRecorded, { name: 'worktime.trainingAttendanceRecorded', handle: (ctx, event) => refreshAttendance(ctx, event.data) });
  subscribe(attendanceCorrected, { name: 'worktime.trainingAttendanceCorrected', handle: (ctx, event) => refreshAttendance(ctx, event.data) });
}
