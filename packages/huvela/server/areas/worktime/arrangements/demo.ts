/**
 * Operation group `arrangements`'s part of the `worktime` area's demo: the Grupo Taruvel's Shift
 * Templates, Work Schedules and Crews, and each tracked relationship's Working-time Arrangement.
 *
 * - São Paulo office: Monday to Friday 08:00 to 17:48 with a one-hour break (44 hours). The three
 *   developers and the intern: flexible, eight hours a day, core window 10:00 to 16:00.
 * - Manaus production: day shift 06:00 to 14:20 and night shift 22:00 to 05:20 (with a pre-assigned
 *   break) on a 6x1 cycle, Crews A and B with different anchors. Maintenance: 12x36 with a regime
 *   basis (an Acceptance), one Crew. The industrial apprentice: four hours a day.
 * - Curitiba warehouse: six days of 7h20. Lisbon: weekdays 09:00 to 18:00 (the `generic` pack).
 * - The acting maintenance manager is `exempt` with a basis (a Document, art. 62 II); the marketing
 *   coordinator in São Paulo is `exempt` with none, so `control_basis_missing` shows on the Time
 *   tab. External workers and contractors have no Arrangement (their traits do not track time).
 *
 * Every story hire already carries the Organization's standard schedule (the people demo sends an
 * empty `worktime.arrangement` value); this part corrects each Arrangement from the hire's date to
 * the story's own, with the hire Movement as origin, through the group's Timeline (audited as
 * `worktime.arrangement.corrected`). No absence source is registered here: time off wires its own,
 * so the Expected Days of the demo say `absences: no_source` until then.
 */
import type { DemoRelationship, DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { createCrew, createSchedule, createTemplate, findScheduleVersion } from './catalogue';
import type { ControlMode } from './domain/expected';
import { type ShiftTemplateContent, defaultAnchor } from './domain/schedules';
import type { Basis } from './schema';
import { arrangementTimeline } from './timelines';

const at = (time: string, day: 0 | 1 = 0) => ({ day, time: LocalTime.parse(time) });
const PUNCH_WINDOW = { leadSeconds: 7200, lagSeconds: 7200 };

type Segment = ShiftTemplateContent['segments'][number];

const work = (from: string, to: string, fromDay: 0 | 1 = 0, toDay: 0 | 1 = 0): Segment => ({ kind: 'work', from: at(from, fromDay), to: at(to, toDay) });

function pause(from: string, to: string, day: 0 | 1 = 0, recording: 'punched' | 'pre_assigned' = 'punched'): Segment {
  const seconds = LocalTime.secondOfDay(LocalTime.parse(to)) - LocalTime.secondOfDay(LocalTime.parse(from));
  return { kind: 'break', from: at(from, day), to: at(to, day), durationSeconds: seconds, paid: false, recording };
}

const shift = (segments: readonly Segment[], holidayTreatment: ShiftTemplateContent['holidayTreatment'] = 'off'): ShiftTemplateContent => ({
  segments,
  attribution: 'start_date',
  punchWindow: PUNCH_WINDOW,
  holidayTreatment,
});

/** The story's templates, by code; the names are what a customer would have typed. */
const TEMPLATES: readonly { code: string; name: string; content: ShiftTemplateContent }[] = [
  { code: 'escritorio_dia', name: 'Escritório — dia', content: shift([work('08:00', '12:00'), pause('12:00', '13:00'), work('13:00', '17:48')]) },
  { code: 'fabrica_dia', name: 'Fábrica — turno do dia', content: shift([work('06:00', '10:00'), pause('10:00', '11:00'), work('11:00', '14:20')]) },
  { code: 'fabrica_noite', name: 'Fábrica — turno da noite', content: shift([work('22:00', '01:00', 0, 1), pause('01:00', '02:00', 1, 'pre_assigned'), work('02:00', '05:20', 1, 1)]) },
  { code: 'manutencao_12h', name: 'Manutenção — 12 horas', content: shift([work('07:00', '12:00'), pause('12:00', '13:00'), work('13:00', '19:00')], 'worked_as_normal') },
  { code: 'aprendiz_4h', name: 'Aprendiz — 4 horas', content: shift([work('08:00', '12:00')]) },
  { code: 'armazem_dia', name: 'Armazém — dia', content: shift([work('08:00', '12:00'), pause('12:00', '13:00'), work('13:00', '16:20')]) },
  { code: 'lisboa_dia', name: 'Lisboa — dia', content: shift([work('09:00', '13:00'), pause('13:00', '14:00'), work('14:00', '18:00')]) },
];

/** A week of `days` working days from Monday, then rest. */
const week = (entry: Id, days: number) => Array.from({ length: 7 }, (_, index) => (index < days ? entry : null));

/** What the story says about one relationship's Arrangement. */
interface StoryArrangement {
  readonly schedule: keyof Schedules;
  readonly crew: keyof Crews | null;
  readonly controlMode: ControlMode;
  readonly controlBasis: Basis | null;
  readonly regimeBasis: Basis | null;
}

type Schedules = Record<'office' | 'flexible' | 'plantDay' | 'plantNight' | 'maintenance' | 'apprentice' | 'warehouse' | 'lisbon', Id>;
type Crews = Record<'a' | 'b' | 'maintenance' | 'people', Id>;

function storyArrangement(story: DemoStory, relationship: DemoRelationship): StoryArrangement {
  const key = relationship.key.replace('relationship:', '');
  const establishment = story.establishments.find(item => item.id === relationship.establishmentId)?.key ?? '';
  const basis = (name: string, kind: Basis['kind'], reasonCode: string): Basis => ({ kind, ref: story.id(`worktime:basis:${name}`), reasonCode, note: null });
  const plain = { crew: null, controlMode: 'punch' as ControlMode, controlBasis: null, regimeBasis: null };
  if (key === 'maintenance-technician-acting') {
    return { ...plain, schedule: 'office', controlMode: 'exempt', controlBasis: basis('acting-manager', 'document', 'art62_ii') };
  }
  if (key === 'marketing-coordinator') return { ...plain, schedule: 'office', controlMode: 'exempt' };
  if (relationship.legalEntityKey === 'legal-entity:taruvel-europa') return { ...plain, schedule: 'lisbon' };
  if (relationship.categoryHint === 'apprentice') return { ...plain, schedule: 'apprentice' };
  if (key.startsWith('maintenance-technician')) return { ...plain, schedule: 'maintenance', crew: 'maintenance', regimeBasis: basis(`${key}-12x36`, 'acceptance', 'art59a_individual') };
  if (establishment === 'establishment:curitiba') return { ...plain, schedule: 'warehouse' };
  if (relationship.schedule === 'flexible') return { ...plain, schedule: 'flexible' };
  if (relationship.schedule === 'night_shift') return { ...plain, schedule: 'plantNight', crew: 'b' };
  if (relationship.schedule === 'day_shift') return { ...plain, schedule: 'plantDay', crew: 'a' };
  if (['hr-analyst', 'people-payroll-coordinator', 'people-assistant'].includes(key)) return { ...plain, schedule: 'office', crew: 'people' };
  return { ...plain, schedule: 'office' };
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const templates = new Map<string, Id>();
    for (const item of TEMPLATES) {
      templates.set(item.code, await createTemplate(ctx, { code: item.code, name: item.name, content: item.content, newId: story.id(`worktime:template:${item.code}`) }));
    }
    const template = (code: string) => templates.get(code)!;
    const europa = story.legalEntity('legal-entity:taruvel-europa').id;
    const schedules: Schedules = {
      office: await createSchedule(ctx, { code: 'escritorio_44h', name: 'Escritório 44h', content: { kind: 'pattern', cycle: week(template('escritorio_dia'), 5) }, newId: story.id('worktime:schedule:office') }),
      flexible: await createSchedule(ctx, {
        code: 'flexivel_tecnologia',
        name: 'Flexível — tecnologia',
        content: { kind: 'flexible', targets: [28_800, 28_800, 28_800, 28_800, 28_800, 0, 0], coreWindow: { from: LocalTime.parse('10:00'), to: LocalTime.parse('16:00') } },
        newId: story.id('worktime:schedule:flexible'),
      }),
      plantDay: await createSchedule(ctx, { code: 'fabrica_dia_6x1', name: 'Fábrica — dia 6x1', content: { kind: 'pattern', cycle: week(template('fabrica_dia'), 6) }, newId: story.id('worktime:schedule:plant-day') }),
      plantNight: await createSchedule(ctx, { code: 'fabrica_noite_6x1', name: 'Fábrica — noite 6x1', content: { kind: 'pattern', cycle: week(template('fabrica_noite'), 6) }, newId: story.id('worktime:schedule:plant-night') }),
      maintenance: await createSchedule(ctx, { code: 'manutencao_12x36', name: 'Manutenção 12x36', content: { kind: 'pattern', cycle: [template('manutencao_12h'), null] }, newId: story.id('worktime:schedule:maintenance') }),
      apprentice: await createSchedule(ctx, { code: 'aprendiz_20h', name: 'Aprendiz 20h', content: { kind: 'pattern', cycle: week(template('aprendiz_4h'), 5) }, newId: story.id('worktime:schedule:apprentice') }),
      warehouse: await createSchedule(ctx, { code: 'armazem_6x1', name: 'Armazém 6x1', content: { kind: 'pattern', cycle: week(template('armazem_dia'), 6) }, newId: story.id('worktime:schedule:warehouse') }),
      lisbon: await createSchedule(ctx, { code: 'lisboa_semana', name: 'Lisboa — semana', legalEntityId: europa, content: { kind: 'pattern', cycle: week(template('lisboa_dia'), 5) }, newId: story.id('worktime:schedule:lisbon') }),
    };
    const manaus = story.establishment('establishment:manaus').id;
    const monday = LocalDate.addDays(story.anchor, 1 - LocalDate.dayOfWeek(story.anchor) - 56);
    const since = LocalDate.addYears(story.anchor, -12);
    const crews: Crews = {
      a: await createCrew(ctx, { establishmentId: manaus, code: 'turma_a', name: 'Turma A', anchorDate: monday, activeFrom: since, newId: story.id('worktime:crew:a') }),
      b: await createCrew(ctx, { establishmentId: manaus, code: 'turma_b', name: 'Turma B', anchorDate: LocalDate.addDays(monday, 3), activeFrom: since, newId: story.id('worktime:crew:b') }),
      maintenance: await createCrew(ctx, { establishmentId: manaus, code: 'manutencao', name: 'Manutenção', anchorDate: monday, activeFrom: since, newId: story.id('worktime:crew:maintenance') }),
      people: await createCrew(ctx, { establishmentId: story.establishment('establishment:sao-paulo').id, code: 'pessoas_sp', name: 'Pessoas — São Paulo', anchorDate: monday, activeFrom: since, newId: story.id('worktime:crew:people') }),
    };
    const versions = new Map<Id, Id>();
    for (const scheduleId of Object.values(schedules)) versions.set(scheduleId, (await findScheduleVersion(ctx, { scheduleId }))!.versionId);

    for (const relationship of story.relationships) {
      const history = await arrangementTimeline.history(ctx, { subjectId: relationship.id });
      const hired = history.rows[0];
      if (!hired?.origin?.movementId) continue;
      const wanted = storyArrangement(story, relationship);
      const scheduleId = schedules[wanted.schedule];
      const crewId = wanted.crew ? crews[wanted.crew] : null;
      const cycle = wanted.schedule === 'flexible' ? null : wanted.schedule === 'maintenance' ? 2 : 7;
      await arrangementTimeline.correct(ctx, {
        subjectId: relationship.id,
        from: hired.from,
        value: {
          scheduleVersionId: versions.get(scheduleId)!,
          crewId,
          anchorDate: crewId || cycle === null ? null : defaultAnchor(cycle, hired.from),
          controlMode: wanted.controlMode,
          controlBasis: wanted.controlBasis,
          regimeBasis: wanted.regimeBasis,
          hourBankPlanVersionId: null,
          hourBankBasis: null,
          timeZone: null,
        },
        reason: 'Jornada da história de demonstração',
        origin: { movementId: hired.origin.movementId },
      });
    }
  },
};
