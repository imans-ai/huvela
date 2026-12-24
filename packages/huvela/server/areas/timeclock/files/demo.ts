/**
 * Operation group `files`'s part of the `timeclock` area's demo: the Manaus plant's clock files,
 * generated for the production and maintenance staff on the plant floor and imported through the
 * group's own entry points, so that the clock's journal, the Attribution Inbox and the Acquisition
 * all show something real.
 *
 * - The first file covers the first five of the ten weekdays before the anchor. Nobody has said yet
 *   who the CPFs on the clock are, so its marks wait in the inbox until each worker is attributed
 *   once (an Attribution with a reason, which records a Recorder Enrolment), through the group's
 *   demo entry: the decision of the story's past, taken by nobody in particular, without a Grant.
 * - The sixth day never arrived: its records are generated but left out, so the clock's numbers skip
 *   them and the Acquisition shows the gap.
 * - The second file covers the last four days. The enrolments match it by themselves, except two
 *   marks of a temporary worker from an agency, whom nobody knows: the one entry the inbox keeps.
 *
 * Four marks a shift (day shift 06:00 to 14:20, night shift 22:00 to 05:20 with a break), moved by
 * up to four minutes from a hash of the relationship key and the date. A night shift starting on a
 * file's last day is in no file (the export stopped at midnight). Results are never seeded.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../kernel/time';
import { DEMO_PLANT_CLOCK } from '../recorders/demo';
import { recorderPolicy, recorders } from '../recorders/recorders';
import { attributionInbox, seedDemoAttributions } from './attribution';
import { importRecorderFile, journalSourceFile } from './imports';
import type { FilePunch, RecorderFileContent } from './ports';
import { programRegistrations, saveProgramRegistration } from './programs';

const DAYS = 10;

/** Wall-clock marks of a shift, with the day offset of each (a night shift ends the next day). */
const SHIFTS: Readonly<Record<'day_shift' | 'night_shift', readonly (readonly [string, number])[]>> = {
  day_shift: [['06:00:00', 0], ['10:00:00', 0], ['11:00:00', 0], ['14:20:00', 0]],
  night_shift: [['22:00:00', 0], ['01:30:00', 1], ['02:30:00', 1], ['05:20:00', 1]],
};

function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

const jitter = (key: string) => (hash(key) % 481) - 240;

function weekdaysBefore(anchor: LocalDate, count: number): LocalDate[] {
  const days: LocalDate[] = [];
  for (let date = LocalDate.addDays(anchor, -1); days.length < count; date = LocalDate.addDays(date, -1)) {
    if (LocalDate.dayOfWeek(date) <= 5) days.unshift(date);
  }
  return days;
}

interface Worker {
  readonly key: string;
  readonly relationshipId: Id;
  readonly cpf: string;
  readonly schedule: 'day_shift' | 'night_shift';
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/** The marks of one shift: pure, deterministic. */
export function demoShiftMarks(input: { relationshipKey: string; date: LocalDate; zone: TimeZone; schedule: 'day_shift' | 'night_shift' }): Instant[] {
  return SHIFTS[input.schedule].map(([time, offset], index) => {
    const planned = Instant.fromLocal(LocalDate.addDays(input.date, offset), LocalTime.parse(time), input.zone);
    return Instant.plus(planned, Duration.seconds(jitter(`${input.relationshipKey}|${input.date}|${index}`)));
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const plant = story.establishment('establishment:manaus');
    const registrations = await programRegistrations(ctx, plant.legalEntityId);
    for (const release of [{ program: 'treatment', name: 'Ponto Taruvel', release: '2.3' }, { program: 'recorder', name: 'Relógio Taruvel', release: '1.7' }] as const) {
      if (registrations.some(row => row.program === release.program && row.details.name === release.name && row.details.release === release.release)) continue;
      await saveProgramRegistration(ctx, { legalEntityId: plant.legalEntityId, program: release.program, details: {
        name: release.name, release: release.release, developerKind: 'cpf', developerNumber: story.fictionalCpf('timeclock:program-developer').replace(/\D/g, ''),
        developerName: 'Lina do Corimbé', email: 'programas@taruvel.example',
      } });
    }
    const floor = story.workLocations.find(item => item.key === 'work-location:manaus-plant');
    const clock = (await recorders(ctx, {})).items.find(item => item.name === DEMO_PLANT_CLOCK && item.establishmentId === plant.id);
    if (!clock || !floor) return;
    const policy = await recorderPolicy(ctx, { legalEntityId: plant.legalEntityId, on: story.anchor });
    if (policy.files === null) return;

    const workers: Worker[] = [];
    for (const relationship of story.relationships) {
      if (relationship.kind !== 'employee' || relationship.draft || relationship.workLocationId !== floor.id) continue;
      if (relationship.schedule !== 'day_shift' && relationship.schedule !== 'night_shift') continue;
      const cpf = story.persons.find(person => person.id === relationship.personId)?.identifiers.find(item => item.scheme === 'cpf')?.value;
      if (!cpf) continue;
      workers.push({ key: relationship.key, relationshipId: relationship.id, cpf: cpf.replace(/\D/g, ''), schedule: relationship.schedule, start: relationship.start, end: relationship.end });
    }
    const days = weekdaysBefore(story.anchor, DAYS);
    const away = (worker: Worker, date: LocalDate) => story.absences.some(absence => absence.relationshipId === worker.relationshipId && absence.from <= date && date <= absence.to);

    let sequence = 0;
    /** Every day's records in order, numbered as the clock numbered them. */
    const perDay = days.map((date, index) => {
      const marks: FilePunch[] = [];
      for (const worker of workers) {
        if (worker.start > date || (worker.end !== null && worker.end < date) || away(worker, date)) continue;
        // The export of a file stops at midnight: a night shift starting on a file's last day is in no file.
        if (worker.schedule === 'night_shift' && (index === 4 || index === DAYS - 1)) continue;
        for (const at of demoShiftMarks({ relationshipKey: worker.key, date, zone: plant.timeZone, schedule: worker.schedule })) {
          marks.push({ kind: 'punch', line: 0, sequence: 0, at, worker: { scheme: 'cpf', value: worker.cpf }, recordedAt: null, collector: null, online: null, hash: null });
        }
      }
      if (index === 7) {
        // A temporary worker from an agency, whom nobody has enrolled: two marks that wait in the inbox.
        const visitor = story.fictionalCpf('timeclock:agency-worker');
        for (const time of ['07:02:00', '15:31:00']) {
          marks.push({ kind: 'punch', line: 0, sequence: 0, at: Instant.fromLocal(date, LocalTime.parse(time), plant.timeZone), worker: { scheme: 'cpf', value: visitor }, recordedAt: null, collector: null, online: null, hash: null });
        }
      }
      marks.sort((a, b) => Instant.compare(a.at, b.at));
      const numbered: FilePunch[] = [];
      for (const mark of marks) {
        sequence += 1;
        numbered.push({ ...mark, sequence });
      }
      return numbered;
    });

    const entity = await getLegalEntity(ctx, { id: plant.legalEntityId });
    const context = { classification: clock.classification?.code ?? null, zone: plant.timeZone };
    const fileOf = (from: number, to: number): string => {
      const content: RecorderFileContent = {
        layout: 'afd',
        version: '003',
        employer: { taxId: plant.taxId.value.replace(/\W/g, ''), name: entity.legalName },
        recorderNumber: clock.externalIdentity?.serial ?? null,
        from: days[from]!,
        to: days[to]!,
        generatedAt: Instant.fromLocal(LocalDate.addDays(days[to]!, 1), LocalTime.parse('07:00:00'), plant.timeZone),
        records: perDay.slice(from, to + 1).flat(),
      };
      return Buffer.from(policy.files!.serialiseFile(content, context)).toString('base64');
    };
    const serial = (clock.externalIdentity?.serial ?? '').replace(/\D/g, '');
    const imported = async (name: string, content: string) => {
      const receipt = await importRecorderFile(ctx, { recorderId: clock.id, file: { name, content } });
      if (receipt.sourceFile.import.state === 'queued') await journalSourceFile(ctx, { sourceFileId: receipt.sourceFile.id });
    };

    await imported(`AFD${serial}${plant.taxId.value.replace(/\W/g, '')}REP_C-1.txt`, fileOf(0, 4));
    // Who each CPF on the clock is, said once; the next file matches them by itself.
    const byCpf = new Map(workers.map(worker => [worker.cpf, worker]));
    const decisions: { journalId: Id; relationshipId: Id; reason: string }[] = [];
    for (const item of (await attributionInbox(ctx, { recorderId: clock.id, limit: 500 })).items) {
      const worker = byCpf.get(item.worker.value);
      // Over a people port that does not know the cast (a test loading the seeds alone), nobody is attributed.
      if (worker && (await people(ctx).employment(ctx, { relationshipId: worker.relationshipId })) !== null) decisions.push({ journalId: item.journalId, relationshipId: worker.relationshipId, reason: 'CPF conferido com o cadastro do relógio e a ficha de registro' });
    }
    await seedDemoAttributions(ctx, { decisions });
    // Day six never arrived; the second file starts after it, so the clock's numbers skip that day's.
    await imported(`AFD${serial}${plant.taxId.value.replace(/\W/g, '')}REP_C-2.txt`, fileOf(6, DAYS - 1));
  },
};
