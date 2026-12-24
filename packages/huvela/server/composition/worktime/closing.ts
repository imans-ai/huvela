/**
 * Composition registration of operation group `closing` of the `worktime` area: subject kinds, the
 * notification type, due work (the period roll, the statement's response window), the capability
 * rule of `huvela.time.review`, and the reactions to a termination, its cancellation and a cancelled
 * relationship. Run at boot by `server/composition/worktime.ts`, in the group order.
 */
import { registerJourneyAction } from '../../areas/journeys/ports';
import { registerClosing, registerPayPeriodSource, timePeriods, timeSheets } from '../../areas/worktime';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { LocalDate } from '../../kernel/time';

import { payPeriods, paySchedules } from '../../areas/pay';

const payrollPeriods: Parameters<typeof registerPayPeriodSource>[0] = {
  async payPeriodOf(ctx, input) {
    const matches: string[] = [];
    for (const schedule of await paySchedules(ctx, { legalEntityId: input.legalEntityId, includeInactive: true })) {
      const periods = await payPeriods(ctx, { payScheduleId: schedule.id, from: input.startsOn, to: input.endsOn });
      for (const period of periods) {
        if (period.from === input.startsOn && period.to === input.endsOn) matches.push(`${schedule.id}:${period.key}`);
      }
    }
    return matches.length === 1 ? matches[0] ?? null : null;
  },
};

export function register(): void {
  registerPayPeriodSource(payrollPeriods);
  registerClosing();
  registerJourneyAction({
    key: 'worktime.close_timesheet', owner: 'worktime', statutory: true, params: {},
    async start(_ctx, { relationshipId, referenceDate }) {
      return `${relationshipId}:${referenceDate ?? ''}`;
    },
    async status(ctx, ref) {
      const [id, on] = ref.split(':');
      const parsed = Id.schema.safeParse(id);
      const date = LocalDate.schema.safeParse(on);
      if (!parsed.success || !date.success) return 'blocked';
      const relationshipId = parsed.data;
      const employment = await people(ctx).employment(ctx, { relationshipId });
      if (!employment) return 'blocked';
      const periods = await timePeriods(ctx, { legalEntityId: employment.legalEntityId, from: date.data, to: date.data });
      try {
        for (const period of periods) {
          const { sheets } = await timeSheets(ctx, { timePeriodId: period.id, lens: 'time' });
          if (sheets.some(sheet => sheet.relationshipId === relationshipId && sheet.state === 'closed')) return 'done';
        }
      }
      catch (error) {
        if (!HuvelaError.is(error, 'no_permission') && !HuvelaError.is(error, 'no_access')) throw error;
        return 'blocked';
      }
      return 'open';
    },
    async reverse() { return 'nothing_to_reverse'; },
  });
}
