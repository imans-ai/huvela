/**
 * Composition registration of operation group `evaluation` of the `recruiting` area: its subject
 * kinds, notification types and its answers to the candidacies group's ports
 * (`registerEvaluation`). Time off answers `recruiting.availability` with no absence reasons. Run
 * at boot by `server/composition/recruiting.ts`, in the group order.
 */
import { registerEvaluation } from '../../areas/recruiting';
import { registerAvailability } from '../../areas/recruiting/ports';
import { awayOn } from '../../areas/time-off';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { employmentContext } from '../../kernel/structure';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../kernel/time';

const utc = TimeZone.parse('UTC');
const noon = LocalTime.parse('12:00');

export function register(): void {
  registerEvaluation();
  registerAvailability({
    async availability(ctx, { personIds, from, to }) {
      const dates = {
        from: LocalDate.addDays(Instant.inZone(from, utc).date, -1),
        to: LocalDate.addDays(Instant.inZone(to, utc).date, 1),
      };
      const relationships = new Map<Id, Id>();
      const answer = new Map<Id, 'available' | 'unavailable'>();
      for (const personId of personIds) {
        for (let on = dates.from; on <= dates.to; on = LocalDate.addDays(on, 1)) {
          for (const employment of await people(ctx).relationshipsOf(ctx, { personId, on })) {
            if (employment.start > on || (employment.end !== null && employment.end < on)) continue;
            relationships.set(employment.relationshipId, personId);
            answer.set(personId, 'available');
          }
        }
      }
      for (const stretch of await awayOn(ctx, { relationshipIds: [...relationships.keys()], ...dates })) {
        const personId = relationships.get(stretch.relationshipId);
        if (!personId || answer.get(personId) === 'unavailable') continue;
        for (let date = stretch.from; date <= stretch.to; date = LocalDate.addDays(date, 1)) {
          const { timeZone: { zone } } = await employmentContext(ctx, { relationshipId: stretch.relationshipId, date });
          const start = Instant.fromLocal(date, stretch.startTime ?? (stretch.dayPart === 'second_half' ? noon : LocalTime.midnight), zone);
          const end = stretch.endTime || stretch.dayPart === 'first_half'
            ? Instant.fromLocal(date, stretch.endTime ?? noon, zone)
            : Instant.startOfDay(LocalDate.addDays(date, 1), zone);
          if (start < to && end > from) {
            answer.set(personId, 'unavailable');
            break;
          }
        }
      }
      return answer;
    },
  });
}
