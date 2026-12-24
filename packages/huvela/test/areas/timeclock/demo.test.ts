/**
 * The demo share of the `timeclock` area: ten weekdays of office and flexible marks, journalled
 * through the area's entry so that both chains are real, with the two irregularities and nothing
 * that reads as a compliance claim. The generator is pure; the load runs the timeclock story and
 * its declared prerequisites.
 */
import { and, asc, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { demoPunches } from '../../../server/areas/timeclock/journal/demo';
import { acquisition, attributionInbox, punchPolicies, punches, sourceFiles, verifyJournal } from '../../../server/areas/timeclock';
import { demoShiftMarks } from '../../../server/areas/timeclock/files/demo';
import { DEMO_PLANT_CLOCK } from '../../../server/areas/timeclock/recorders/demo';
import { timeclockJournal } from '../../../server/areas/timeclock/journal/schema';
import { timeclockRecorder } from '../../../server/areas/timeclock/recorders/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { verifyEvidenceChain } from '../../../server/kernel/audit';
import { devices } from '../../../server/kernel/devices';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const date = LocalDate.parse('2026-11-12');
const minutesOff = (mark: Instant, planned: string) => {
  const target = Instant.fromLocal(date, planned as never, SAO_PAULO);
  return Math.abs(Instant.durationBetween(mark, target).toSeconds()) / 60;
};

describe('demoPunches', () => {
  const office = { relationshipKey: 'relationship:someone', date, zone: SAO_PAULO, schedule: 'office' as const, irregularity: null };

  it('gives four marks a day within four minutes of the schedule, the same ones every time', () => {
    const marks = demoPunches(office);
    expect(marks).toHaveLength(4);
    ['08:00:00', '12:00:00', '13:00:00', '17:48:00'].forEach((planned, index) => expect(minutesOff(marks[index]!, planned)).toBeLessThanOrEqual(4));
    expect(demoPunches(office)).toEqual(marks);
    expect(demoPunches({ ...office, relationshipKey: 'relationship:another' })).not.toEqual(marks);
  });

  it('follows the flexible schedule, forgets an exit and taps twice on request', () => {
    const flexible = demoPunches({ ...office, schedule: 'flexible' });
    expect(minutesOff(flexible[0]!, '09:30:00')).toBeLessThanOrEqual(4);
    expect(demoPunches({ ...office, irregularity: 'forgotten_exit' })).toHaveLength(3);
    const double = demoPunches({ ...office, irregularity: 'double_tap' });
    expect(double).toHaveLength(5);
    expect(Math.abs(Instant.durationBetween(double[0]!, double[1]!).toSeconds())).toBe(40);
  });
});

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const modules = new Set<string>();
  function include(module: string): void {
    if (modules.has(module)) return;
    modules.add(module);
    for (const dependency of demoSeeds.find(entry => entry.module === module)?.demo?.dependsOn ?? []) include(dependency);
  }
  include('timeclock');
  const loaded = await loadDemo(ctx, { seeds: demoSeeds.filter(entry => modules.has(entry.module)) });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

/** The browser punches of the built-in Recorders (the plant clock's imported marks are checked apart). */
const journal = async () => (await t.db.select().from(timeclockJournal).where(eq(timeclockJournal.organizationId, t.organization.id)).orderBy(asc(timeclockJournal.recordedAt)))
  .filter(row => row.transport === 'direct');
const marksOf = async (key: string) => (await journal()).filter(row => row.relationshipId === s.relationship(key).id);

describe('the loaded demo', () => {
  it('sets up the Manaus kiosk and its zone-only policy', async () => {
    const plant = s.establishment('establishment:manaus');
    expect((await devices(ctx, { kind: 'kiosk', establishmentId: plant.id })).items).toEqual([
      expect.objectContaining({ capabilities: [expect.objectContaining({ code: 'timeclock.punch' })] }),
    ]);
    expect((await punchPolicies(ctx, {})).items).toContainEqual(expect.objectContaining({ establishmentId: plant.id, location: 'zone_only', zones: [expect.objectContaining({ name: 'Portaria da fábrica' })] }));
  });
  it('holds ten weekdays of marks before the anchor, never on weekends or on the anchor, of employees and interns on an office or flexible schedule', async () => {
    const rows = await journal();
    expect(rows.length).toBeGreaterThan(300);
    const dates = new Set(rows.map(row => row.localDate!));
    expect(dates.size).toBe(10);
    for (const day of dates) {
      expect(LocalDate.dayOfWeek(day), day).toBeLessThanOrEqual(5);
      expect(LocalDate.compare(day, s.anchor), day).toBeLessThan(0);
    }
    expect(new Set(rows.map(row => row.collector))).toEqual(new Set(['web']));
    expect(rows.every(row => row.kind === 'punch' && row.idempotencyKey === null)).toBe(true);
  });

  it('holds the two irregularities, each on a different person', async () => {
    const forgetful = await marksOf('relationship:sales-representative');
    const perDay = new Map<string, number>();
    for (const row of forgetful) perDay.set(row.localDate!, (perDay.get(row.localDate!) ?? 0) + 1);
    expect([...perDay.values()].filter(count => count === 3)).toHaveLength(1);
    const tapper = await marksOf('relationship:accountant');
    expect(tapper.filter(row => row.annotations?.includes('probable_duplicate'))).toHaveLength(1);
  });

  it('keeps every built-in Recorder managerial (or without a classification), and every chain intact', async () => {
    const recorders = await t.db.select().from(timeclockRecorder).where(eq(timeclockRecorder.organizationId, t.organization.id));
    expect(recorders.filter(recorder => recorder.kind === 'builtin').length).toBeGreaterThan(0);
    expect(recorders.filter(recorder => recorder.kind !== 'builtin').map(recorder => [recorder.name, recorder.classification])).toEqual([[DEMO_PLANT_CLOCK, 'rep_c']]);
    for (const recorder of recorders) {
      if (recorder.kind === 'builtin') expect(recorder.classification === null || recorder.classification === 'managerial', recorder.name).toBe(true);
      expect(await verifyJournal(ctx, { recorderId: recorder.id })).toMatchObject({ valid: true, checked: recorder.lastSequence });
    }
    expect(await verifyEvidenceChain(ctx, {})).toMatchObject({ valid: true });
  });

  it('records the server a few seconds after each mark, and keeps no capture evidence', async () => {
    const [first] = await t.db.select().from(timeclockJournal)
      .where(and(eq(timeclockJournal.organizationId, t.organization.id), eq(timeclockJournal.sequence, 1)))
      .orderBy(asc(timeclockJournal.recordedAt)).limit(1);
    expect(Instant.durationBetween(first!.punchedAt!, first!.recordedAt).toSeconds()).toBe(2);
    expect(first!.evidenceCommitment).toBeNull();
  });
});

describe('the plant clock of the loaded demo', () => {
  const clock = async () => (await t.db.select().from(timeclockRecorder).where(and(eq(timeclockRecorder.organizationId, t.organization.id), eq(timeclockRecorder.name, DEMO_PLANT_CLOCK))))[0]!;

  it('imported two files of the plant floor, each journalled once, with the clock\'s numbers skipping the day that never arrived', async () => {
    const recorder = await clock();
    const files = (await sourceFiles(ctx, { recorderId: recorder.id })).items;
    expect(files).toHaveLength(2);
    expect(files.every(file => file.import.state === 'imported' && file.layout.version === '003' && file.warnings.length === 0)).toBe(true);
    const view = await acquisition(ctx, { recorderId: recorder.id, from: LocalDate.addDays(s.anchor, -20), to: LocalDate.addDays(s.anchor, -1) });
    const [own] = view.recorders;
    expect(own!.sequenceGaps).toHaveLength(1);
    expect(own!.days.some(day => day.state === 'gap')).toBe(true);
    expect(own!.days.some(day => day.state === 'complete')).toBe(true);
  });

  it('keeps one entry in the Attribution Inbox: the agency worker nobody enrolled', async () => {
    const inbox = await attributionInbox(ctx, {});
    expect(inbox.items).toEqual([expect.objectContaining({ marks: 2, reason: 'unknown_identifier', worker: { scheme: 'cpf', value: s.fictionalCpf('timeclock:agency-worker') } })]);
  });

  it('gives a plant worker the marks of both files: attributed from the first, matched by the enrolment in the second', async () => {
    const operator = s.relationship('relationship:operator-3');
    const marks = await punches(ctx, { relationshipIds: [operator.id], from: LocalDate.addDays(s.anchor, -20), to: LocalDate.addDays(s.anchor, -1) });
    expect(marks.length).toBeGreaterThan(16);
    expect(new Set(marks.map(mark => mark.transport))).toEqual(new Set(['import']));
    expect(await verifyJournal(ctx, { recorderId: (await clock()).id })).toMatchObject({ valid: true });
  });

  it('generates four marks a shift, a night shift ending the next morning', () => {
    const zone = TimeZone.parse('America/Manaus');
    const night = demoShiftMarks({ relationshipKey: 'relationship:someone', date, zone, schedule: 'night_shift' });
    expect(night).toHaveLength(4);
    expect(Instant.inZone(night[3]!, zone).date).toBe(LocalDate.addDays(date, 1));
    expect(demoShiftMarks({ relationshipKey: 'relationship:someone', date, zone, schedule: 'night_shift' })).toEqual(night);
  });
});
