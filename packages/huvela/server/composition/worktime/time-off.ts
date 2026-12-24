import { awayOn, datesBetween, registerAttendanceGaps, registerCompensatoryBank, registerWorkPattern, workPatternFromExpectedDays } from '../../areas/time-off';
import { acknowledgeAttendanceGap, attendanceFindings, attendanceHours, hourBank, registerAbsenceSource, workPattern } from '../../areas/worktime';
import { HuvelaError } from '../../kernel/errors';
import { employmentContext } from '../../kernel/structure';
import { Instant, LocalDate } from '../../kernel/time';

export function register(): void {
  registerCompensatoryBank(hourBank);
  registerWorkPattern({
    async workPattern(ctx, input) {
      const days = await workPattern(ctx, input);
      return days.length === LocalDate.daysBetween(input.from, input.to) + 1 ? workPatternFromExpectedDays(days) : 'unknown';
    },
    async hoursWorked(ctx, input) {
      const seconds = await attendanceHours(ctx, input);
      return seconds === null ? 'unknown' : (seconds / 3600).toFixed(4).replace(/\.?0+$/, '');
    },
  });
  registerAttendanceGaps({
    async gaps(ctx, input) {
      return (await attendanceFindings(ctx, input)).map(finding => ({
        key: `${finding.relationshipId}:${finding.date}`, relationshipId: finding.relationshipId,
        date: finding.date, revision: finding.revision, expectedSeconds: null,
      }));
    },
    async handBack(ctx, input) {
      const findings = await attendanceFindings(ctx, { legalEntityIds: [], relationshipId: input.relationshipId, from: input.date, to: input.date });
      const finding = findings.find(row => `${row.relationshipId}:${row.date}` === input.key && row.revision === input.revision);
      if (!finding) throw new HuvelaError('version_conflict');
      await acknowledgeAttendanceGap(ctx, { finding, note: input.note });
    },
  });
  registerAbsenceSource({
    id: 'time-off',
    async excused(ctx, input) {
      const intervals = [];
      for (const stretch of await awayOn(ctx, input)) {
        for (const date of datesBetween(stretch.from, stretch.to)) {
          const wholeDay = stretch.coverage === 'full_day';
          const setting = !wholeDay && stretch.startTime && stretch.endTime ? await employmentContext(ctx, { relationshipId: stretch.relationshipId, date }) : null;
          if (!wholeDay && (!setting || !stretch.startTime || !stretch.endTime)) continue;
          intervals.push({ relationshipId: stretch.relationshipId, date, wholeDay,
            from: setting && stretch.startTime ? Instant.fromLocal(date, stretch.startTime, setting.timeZone.zone) : null,
            to: setting && stretch.endTime ? Instant.fromLocal(date, stretch.endTime, setting.timeZone.zone) : null,
            paid: stretch.payer !== 'none', countsAsWorked: stretch.serviceTimeCounts === true,
            provisional: stretch.provisional, reasonClass: stretch.reasonClass, sourceRef: stretch.absenceId,
          });
        }
      }
      return { state: 'known', intervals };
    },
  });
}
