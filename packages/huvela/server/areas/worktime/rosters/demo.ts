/**
 * Operation group `rosters`'s part of the `worktime` area's demo: the Manaus production roster of
 * Crews A and B over four weeks around the anchor, painted from each member's 6x1 cycle and
 * published, then changed and published again: a night operator moved to the day shift the morning
 * after a night (a rest of forty minutes, a warning) and the employee persona given a day off, both
 * inside the notice window (`late_roster_change`). And the maintenance Crew's standby nights
 * (`standby`, remote) on two of a technician's rest days.
 *
 * Built through the group's own `writeRoster` and `writePublication` with the access check left to
 * the system (the story has no planner with a population of its own); every write is audited.
 * Both versions are published at load time: the second's changes are late because they are dated
 * within seven days of the anchor.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { loadExpectedDays } from '../arrangements/expected';
import type { DraftShiftInput } from './drafts';
import { findRoster, writeRoster } from './drafts';
import { covers, membersOf, paletteOf } from './members';
import { writePublication } from './publish';

const DAYS = 28;

/** Paint the crew's normal pattern before a roster is published. */
async function paint(ctx: CommandContext, crewIds: Id[], from: LocalDate, to: LocalDate): Promise<DraftShiftInput[]> {
  const byVersion = new Map((await paletteOf(ctx)).map(item => [item.versionId, item.id]));
  const members = await membersOf(ctx, crewIds, from, to);
  const load = await loadExpectedDays(ctx, { relationshipIds: members.map(member => member.relationshipId), from, to });
  const shifts: DraftShiftInput[] = [];
  for (const member of members) {
    for (const [date, day] of load.days.get(member.relationshipId) ?? []) {
      if (!member.memberships.some(item => covers(item, date))) continue;
      if (date < member.start || (member.end !== null && date > member.end) || day.state !== 'known') continue;
      const templateId = day.pins.templateVersionId ? byVersion.get(day.pins.templateVersionId) : null;
      if (day.kind === 'work' && templateId) shifts.push({ relationshipId: member.relationshipId, date, kind: 'work', templateId });
      else if (day.kind === 'rest') shifts.push({ relationshipId: member.relationshipId, date, kind: 'rest' });
    }
  }
  return shifts;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const manaus = story.establishment('establishment:manaus').id;
    const crewA = story.id('worktime:crew:a');
    const crewB = story.id('worktime:crew:b');
    const maintenance = story.id('worktime:crew:maintenance');
    const from = LocalDate.addDays(story.anchor, 1 - LocalDate.dayOfWeek(story.anchor) - 7);
    const to = LocalDate.addDays(from, DAYS - 1);
    const productionId = story.id('worktime:roster:production');
    if (await findRoster(ctx, productionId).catch(() => null)) return;

    const peopleCrew = story.id('worktime:crew:people');
    const peopleShifts = await paint(ctx, [peopleCrew], from, to);
    if (peopleShifts.length > 0) {
      const rosterId = story.id('worktime:roster:people');
      await writeRoster(ctx, {
        newId: rosterId, establishmentId: story.establishment('establishment:sao-paulo').id,
        name: 'Cobertura da equipe de Pessoas — São Paulo', crewIds: [peopleCrew], from, to, shifts: peopleShifts,
      }, { authorize: false });
      await writePublication(ctx, { rosterId }, { authorize: false });
    }

    const shifts = await paint(ctx, [crewA, crewB], from, to);
    const input = { establishmentId: manaus, name: 'Produção Manaus — turmas A e B', crewIds: [crewA, crewB], from, to };
    await writeRoster(ctx, { ...input, shifts, newId: productionId }, { authorize: false });
    await writePublication(ctx, { rosterId: productionId }, { authorize: false });

    // The second version: a night operator on the day shift the morning after a night, and a day off for the employee persona.
    const night = story.relationship(story.cases.nightWorker).id;
    const employee = story.relationship('relationship:operator').id;
    const day = (await paletteOf(ctx)).find(item => item.code === 'fabrica_dia')?.id;
    const changed = [...shifts];
    const replace = (relationshipId: Id, date: LocalDate, next: DraftShiftInput) => {
      const index = changed.findIndex(item => item.relationshipId === relationshipId && item.date === date);
      if (index >= 0) changed[index] = next;
    };
    const nightDates = shifts.filter(item => item.relationshipId === night && item.kind === 'work').map(item => item.date);
    const moved = nightDates.find(date => LocalDate.compare(date, LocalDate.addDays(story.anchor, 1)) >= 0 && nightDates.includes(LocalDate.addDays(date, -1)));
    if (moved && day) replace(night, moved, { relationshipId: night, date: moved, kind: 'work', templateId: day, label: 'Cobertura do turno do dia' });
    const offDate = shifts.find(item => item.relationshipId === employee && item.kind === 'work' && LocalDate.compare(item.date, LocalDate.addDays(story.anchor, 3)) >= 0)?.date;
    if (offDate) replace(employee, offDate, { relationshipId: employee, date: offDate, kind: 'rest', label: 'Folga combinada' });
    if ((moved && day) || offDate) {
      await writeRoster(ctx, { ...input, rosterId: productionId, shifts: changed }, { authorize: false });
      await writePublication(ctx, { rosterId: productionId }, { authorize: false });
    }

    // Maintenance: standby nights, at home, on two rest days of one technician.
    const technicians = await membersOf(ctx, [maintenance], from, to);
    const technician = technicians[0];
    if (!technician) return;
    const days = await loadExpectedDays(ctx, { relationshipIds: [technician.relationshipId], from: story.anchor, to });
    const restDays = [...(days.days.get(technician.relationshipId)?.values() ?? [])].filter(item => item.state === 'known' && item.kind === 'rest').slice(0, 2);
    const maintenanceId = story.id('worktime:roster:maintenance');
    await writeRoster(ctx, {
      establishmentId: manaus,
      name: 'Manutenção — sobreaviso',
      crewIds: [maintenance],
      from,
      to,
      shifts: restDays.map(item => ({
        relationshipId: technician.relationshipId,
        date: item.date,
        kind: 'standby' as const,
        segments: [{ kind: 'standby' as const, from: '19:00', to: '07:00', toNextDay: true, location: 'remote' as const }],
        label: 'Sobreaviso',
      })),
      newId: maintenanceId,
    }, { authorize: false });
    if (restDays.length > 0) await writePublication(ctx, { rosterId: maintenanceId }, { authorize: false });
  },
};
