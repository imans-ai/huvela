/**
 * The leaves and Formalities share of the demo story: Cleide's sickness with her certificate
 * awaiting review and the Benefit Case to request, Hélio's sickness with the benefit granted from
 * day 16 and the return exam due at his return, Beatriz's maternity leave from the birth with her
 * confirmed pregnancy protection, and her leave's filing recorded locally with a reference that
 * says nothing was transmitted; Anderson's sickness corrected to a work accident with its
 * Occurrence Reference. The story is loaded with the seeds time off depends on, as the development
 * middleware loads them, through the cast's people port.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import {
  timeOffAbsence, timeOffAbsenceSegment, timeOffBenefitCase, timeOffCertificate, timeOffFormality, timeOffParentalLeave, timeOffProtectionFact,
} from '../../../server/areas/time-off/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { registerDemoDefaults } from '../../support/demo';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { Id } from '../../../server/kernel/ids';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

/** Time off's seed and every seed it depends on, so that a later module's seed does not stand in the way. */
function timeOffSeeds() {
  const byModule = new Map(demoSeeds.map(entry => [entry.module, entry]));
  const wanted = new Set<string>();
  const visit = (module: string) => {
    if (wanted.has(module)) return;
    wanted.add(module);
    for (const dependency of byModule.get(module)?.demo?.dependsOn ?? []) visit(dependency);
  };
  visit('time-off');
  return demoSeeds.filter(entry => wanted.has(entry.module));
}

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: timeOffSeeds() });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

const certificatesOf = (absenceId: Id) => t.db.select().from(timeOffCertificate).where(and(eq(timeOffCertificate.organizationId, t.organization.id), eq(timeOffCertificate.absenceId, absenceId)));
const benefitOf = (absenceId: Id) => t.db.select().from(timeOffBenefitCase).where(and(eq(timeOffBenefitCase.organizationId, t.organization.id), eq(timeOffBenefitCase.absenceId, absenceId)));

describe('the demo\'s leaves', () => {
  it('Cleide: her certificate awaits review and the benefit is to be requested from day 16', async () => {
    const absenceId = s.id('absence:cleide-sick');
    expect(await certificatesOf(absenceId)).toEqual([expect.objectContaining({ reviewState: 'received', submittedBy: 'self' })]);
    expect(await benefitOf(absenceId)).toEqual([expect.objectContaining({ state: 'to_request', benefitKind: 'temporary_incapacity' })]);
  });

  it('Hélio: the benefit granted re-treated the days from 16, and the return exam is due at his return', async () => {
    const absenceId = s.id('absence:helio-sick');
    expect(await benefitOf(absenceId)).toEqual([expect.objectContaining({ state: 'granted' })]);
    const segments = await t.db.select().from(timeOffAbsenceSegment).where(eq(timeOffAbsenceSegment.absenceId, absenceId));
    expect(segments.map(segment => segment.kind)).toContain('benefit_granted');
    const formalities = await t.db.select().from(timeOffFormality).where(eq(timeOffFormality.absenceId, absenceId));
    expect(formalities.find(row => row.code === 'return_exam')).toMatchObject({ state: 'open' });
  });

  it('Beatriz: the maternity leave from the birth, the pregnancy protection confirmed, the filing recorded locally with nothing transmitted', async () => {
    const absenceId = s.id('absence:beatriz-maternity');
    expect(await t.db.select().from(timeOffParentalLeave).where(eq(timeOffParentalLeave.absenceId, absenceId))).toEqual([expect.objectContaining({ event: 'birth', statutoryDays: 120 })]);
    const protection = await t.db.select().from(timeOffProtectionFact).where(eq(timeOffProtectionFact.organizationId, t.organization.id));
    expect(protection).toEqual([expect.objectContaining({ basis: 'pregnancy', state: 'confirmed', absenceId })]);
    const [filing] = await t.db.select().from(timeOffFormality).where(and(eq(timeOffFormality.absenceId, absenceId), eq(timeOffFormality.code, 'leave_filing')));
    expect(filing).toMatchObject({ state: 'done', completion: 'recorded_locally' });
    expect(filing!.evidenceReference).toContain('nada foi transmitido');
  });

  it('holds no diagnosis and no file', async () => {
    const certificates = await t.db.select().from(timeOffCertificate).where(eq(timeOffCertificate.organizationId, t.organization.id));
    expect(certificates.every(row => row.documentId === null)).toBe(true);
  });

  it('Anderson: his sickness found work-related, with the occurrence it follows and its nexus published once', async () => {
    const absenceId = s.id('time-off:absence:anderson-back-strain');
    const [row] = await t.db.select().from(timeOffAbsence).where(eq(timeOffAbsence.id, absenceId));
    expect(row).toMatchObject({ typeCode: 'br.work_accident', category: 'work_accident', occurrenceRefKind: 'occurrence', occurrenceRefId: s.id('safety:occurrence:anderson-back-strain'), nexusRecognisedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'time-off.absence.nexusRecognised.v1')));
    expect(events.map(event => event.subjectId)).toEqual([absenceId]);
    expect(await certificatesOf(absenceId)).toEqual([expect.objectContaining({ reviewState: 'accepted' })]);
  });
});
