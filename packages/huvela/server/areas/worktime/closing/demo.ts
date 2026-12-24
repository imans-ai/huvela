/**
 * Operation group `closing`'s part of the `worktime` area's demo: a Time Period Calendar of
 * calendar months for every Legal Entity of the story, from the start of the month before the
 * anchor, which opens the previous period and the current one with their sheets. The office staff
 * of São Paulo have their marks for the whole previous period (the `timeclock` demo journals only
 * the last ten weekdays; this part journals the earlier weekdays of the period the same way,
 * through `timeclock`'s demo entry). As the administrator persona, HR waives the manager's review
 * of selected previous-period sheets and closes them through the real command: the sheets with
 * complete marks close (statements issued, locks taken, the first hand-off revision); the others,
 * with days without marks, stay open with their blocking findings, as do the current period's
 * sheets.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate, LocalTime } from '../../../kernel/time';
import { type SeedPunch, seedDemoPunches } from '../../timeclock';
import { saveTimePeriodCalendar, timePeriods } from './calendars';
import { closeSheets, waiveGate } from './close';
import { CLOSE_CAPABILITY, CONFIGURE_PERMISSION, VIEW_CAPABILITY } from './kinds';
import { currentSheet } from './sheets';

/** The office pattern of the `timeclock` demo: in, lunch out, lunch in, out. */
const OFFICE = ['08:00:00', '12:00:00', '13:00:00', '17:48:00'];
/** How many São Paulo office workers get the whole previous period's marks. */
const CAST = 8;
/** The weekdays before the anchor the `timeclock` demo already journals. */
const JOURNALLED_WEEKDAYS = 10;

const PERMISSIONS = [CONFIGURE_PERMISSION, CLOSE_CAPABILITY, VIEW_CAPABILITY] as const;

/** FNV-1a, as the `timeclock` demo hashes its jitter. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** The first of the weekdays the `timeclock` demo journals. */
function firstJournalled(anchor: LocalDate): LocalDate {
  let date = anchor;
  for (let found = 0; found < JOURNALLED_WEEKDAYS;) {
    date = LocalDate.addDays(date, -1);
    if (LocalDate.dayOfWeek(date) <= 5) found += 1;
  }
  return date;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const previous = LocalDate.addMonths(LocalDate.startOfMonth(story.anchor), -1);
    const previousEnd = LocalDate.addDays(LocalDate.startOfMonth(story.anchor), -1);
    const saoPaulo = story.establishment('establishment:sao-paulo');
    const administratorId = story.persona('administrator').personId;
    const cast = story.relationships.filter(item => !item.draft
      && item.personId !== administratorId
      && item.kind === 'employee'
      && item.schedule === 'office'
      && item.end === null
      && item.establishmentId === saoPaulo.id
      && item.start < previous).slice(0, CAST);
    const until = LocalDate.min(previousEnd, LocalDate.addDays(firstJournalled(story.anchor), -1));
    const punches: SeedPunch[] = [];
    for (const relationship of cast) {
      for (let date = previous; date <= until; date = LocalDate.addDays(date, 1)) {
        if (LocalDate.dayOfWeek(date) > 5) continue;
        if (story.absences.some(absence => absence.relationshipId === relationship.id && absence.from <= date && date <= absence.to)) continue;
        OFFICE.forEach((time, index) => {
          const planned = Instant.fromLocal(date, LocalTime.parse(time), saoPaulo.timeZone, 'compatible');
          const jitter = (hash(`${relationship.key}|${date}|${index}`) % 241) - 120;
          punches.push({ personId: relationship.personId, relationshipId: relationship.id, punchedAt: Instant.plus(planned, Duration.seconds(jitter)), collector: 'web' });
        });
      }
    }
    if (punches.length > 0) await seedDemoPunches(ctx, { punches });

    await asPersona(ctx, { story, persona: 'administrator', permissions: PERMISSIONS }, async (as) => {
      for (const entity of story.legalEntities) {
        await saveTimePeriodCalendar(as, {
          id: story.id(`worktime:period-calendar:${entity.key}`),
          legalEntityId: entity.id,
          startDay: 1,
          competenceRule: 'end_month',
          reviewDays: 3,
          closingDays: 5,
          managerReviewGate: true,
          effectiveFrom: previous,
        });
      }
      const prior = await timePeriods(as, { from: previous, to: previousEnd });
      const closable: Id[] = [];
      for (const relationship of cast) {
        const period = prior.find(item => item.legalEntityId === relationship.legalEntityId && item.endsOn === previousEnd);
        const sheet = period ? await currentSheet(as, relationship.id, period.id) : null;
        if (!sheet) continue;
        await waiveGate(as, { sheetId: sheet.id, gate: 'manager_review', reason: 'Gestor de férias no fechamento; o RH conferiu os dias.' });
        closable.push(sheet.id);
      }
      if (closable.length > 0) await closeSheets(as, { sheetIds: closable });
    });
  },
};
