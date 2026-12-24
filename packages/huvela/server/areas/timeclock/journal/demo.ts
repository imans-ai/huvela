/**
 * Operation group `journal`'s part of the `timeclock` area's demo: the browser punches of the
 * office staff, generated deterministically and journalled through the group's batched seed entry,
 * so that both chains are real and the built-in Recorders (São Paulo, Curitiba, Manaus
 * administrative building: `managerial`; Lisbon: no classification) exist.
 *
 * For every employee and intern on an office or flexible schedule, the ten weekdays before the
 * anchor (never the anchor itself), four marks a day in the Establishment's zone, each moved by up
 * to four minutes from a hash of the relationship key and the date, so most days sit inside any
 * tolerance. Two named irregularities, each on a different person: a forgotten exit and a double
 * tap (annotated `probable_duplicate`). Absences of the story are skipped. Results are never
 * seeded: they are computed. The plant's shifts and the external clock's AFD are seeded by the
 * `files` group's demo, the kiosk by the `recorders` group's.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../kernel/time';
import { type SeedPunch, seedDemoPunches } from './seed';

const DAYS = 10;

const PATTERNS: Readonly<Record<'office' | 'flexible', readonly string[]>> = {
  office: ['08:00:00', '12:00:00', '13:00:00', '17:48:00'],
  flexible: ['09:30:00', '12:30:00', '13:30:00', '18:00:00'],
};

/** Each a different person (no more than one irregularity per person per week). */
const IRREGULARITIES: Readonly<Record<string, { readonly day: number; readonly kind: 'forgotten_exit' | 'double_tap' }>> = {
  'relationship:sales-representative': { day: 3, kind: 'forgotten_exit' },
  'relationship:accountant': { day: 6, kind: 'double_tap' },
};

/** FNV-1a: a small stable hash, so the same story always gives the same marks. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** Up to four minutes either way, in whole seconds. */
const jitter = (key: string) => (hash(key) % 481) - 240;

/** The weekdays before the anchor, oldest first. */
function weekdaysBefore(anchor: LocalDate, count: number): LocalDate[] {
  const days: LocalDate[] = [];
  for (let date = LocalDate.addDays(anchor, -1); days.length < count; date = LocalDate.addDays(date, -1)) {
    if (LocalDate.dayOfWeek(date) <= 5) days.unshift(date);
  }
  return days;
}

/** The punches of one relationship on one date: pure, deterministic. */
export function demoPunches(input: { relationshipKey: string; date: LocalDate; zone: TimeZone; schedule: 'office' | 'flexible'; irregularity: 'forgotten_exit' | 'double_tap' | null }): Instant[] {
  const marks = PATTERNS[input.schedule].map((time, index) => {
    const planned = Instant.fromLocal(input.date, LocalTime.parse(time), input.zone);
    return Instant.plus(planned, Duration.seconds(jitter(`${input.relationshipKey}|${input.date}|${index}`)));
  });
  if (input.irregularity === 'forgotten_exit') marks.pop();
  if (input.irregularity === 'double_tap') {
    const first = marks[0];
    if (first) marks.splice(1, 0, Instant.plus(first, Duration.seconds(40)));
  }
  return marks;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const days = weekdaysBefore(story.anchor, DAYS);
    const zoneOf = new Map<Id, TimeZone>(story.establishments.map(establishment => [establishment.id, establishment.timeZone]));
    const punches: SeedPunch[] = [];
    for (const relationship of story.relationships) {
      if (relationship.kind !== 'employee' && relationship.kind !== 'intern') continue;
      if (relationship.schedule !== 'office' && relationship.schedule !== 'flexible') continue;
      const zone = zoneOf.get(relationship.establishmentId);
      if (!zone) continue;
      const irregular = IRREGULARITIES[relationship.key];
      days.forEach((date, index) => {
        if (relationship.start > date || (relationship.end !== null && relationship.end < date)) return;
        const away = story.absences.some(absence => absence.relationshipId === relationship.id && absence.from <= date && date <= absence.to);
        if (away) return;
        const marks = demoPunches({
          relationshipKey: relationship.key,
          date,
          zone,
          schedule: relationship.schedule as 'office' | 'flexible',
          irregularity: irregular && irregular.day === index ? irregular.kind : null,
        });
        for (const punchedAt of marks) punches.push({ personId: relationship.personId, relationshipId: relationship.id, punchedAt, collector: 'web' });
      });
    }
    await seedDemoPunches(ctx, { punches });
  },
};
