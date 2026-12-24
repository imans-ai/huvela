/**
 * What time off offers health and safety, through the area's entry point: an Absence keeps an
 * opaque Occurrence Reference, stored and returned and never resolved; a sickness corrected to a
 * work accident is a Recognised Nexus, published once per recognition; occupational health reads
 * the Protection Facts under its own capability, the basis only with its class (access cases as
 * data); the return check tells `pending` from `unknown`; a Designated Reviewer's Grant constraints
 * hold on the certificate operations; certificate files are disposed of by the rule
 * `time-off.certificates`, one absence at a time.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import {
  absence, absenceKind, certificateQueue, changeAbsence, correctAbsence, leaveDetail, openCertificateFile, previewAbsenceChange, protectionFacts, recordAbsence, recordBenefitStep,
  recordPregnancyNotice, reviewCertificate, submitMyCertificate,
} from '../../../server/areas/time-off';
import { registerFitnessForReturn } from '../../../server/areas/time-off/ports';
import { timeOffAbsence, timeOffBenefitCase, timeOffCertificate } from '../../../server/areas/time-off/schema';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { createPolicy } from '../../../server/kernel/documents';
import { document } from '../../../server/kernel/documents/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { approveDisposal, executeDisposal, proposeDisposal, registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, expectAuditEvent, grantFor, linkFor } from '../../support';
import { CERTIFICATES, type LeavesWorld, MANAGE, PHOTO, REQUEST, VIEW, day, designatedReviewer, leavesWorld, sessionOf, settle } from './leaves-world';

const OH_VIEW = 'huvela.occupational_health.view';
const NEXUS = 'time-off.absence.nexusRecognised.v1';

beforeAll(() => {
  registerProcessingDeclarations(privacyDeclarations);
});

const sickness = (w: LeavesWorld, from: string, to: string, extra: Partial<Parameters<typeof recordAbsence>[1]> = {}) =>
  recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.sickness', startsOn: day(from), endsOn: day(to), ...extra });

async function nexusEvents(w: LeavesWorld, absenceId: Id) {
  return w.t.db.select({ data: outboxEvent.data }).from(outboxEvent)
    .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, NEXUS), eq(outboxEvent.subjectId, absenceId)));
}

describe('the Occurrence Reference', () => {
  it('is stored and returned as given, never resolved, changed and removed by HR', async () => {
    const w = await leavesWorld();
    // An id no record of this Organization carries: time off never looks it up.
    const occurrence = { kind: 'occurrence' as const, id: newId() };
    const recorded = await expectAuditEvent(w.t, { action: 'time-off.absence.recorded', subject: { kind: 'time_off_absence' } },
      () => recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.work_accident', startsOn: day('2026-11-20'), endsOn: day('2026-11-24'), occurrenceRef: occurrence }));
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).occurrenceRef).toEqual(occurrence);

    const report = { kind: 'accident_report' as const, id: newId() };
    const changed = await changeAbsence(w.t.ctx, { absenceId: recorded.id, occurrenceRef: report }, { expectedVersion: recorded.version });
    expect(changed.version).toBe(recorded.version + 1);
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).occurrenceRef).toEqual(report);
    await expect(changeAbsence(w.t.ctx, { absenceId: recorded.id, occurrenceRef: null }, { expectedVersion: recorded.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await changeAbsence(w.t.ctx, { absenceId: recorded.id, occurrenceRef: null }, { expectedVersion: changed.version });
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).occurrenceRef).toBeNull();
  });

  it('is linked to an absence that ended without a preview, and hidden from a reader without the class', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-11-24');
    w.clock.set(Instant.parse('2026-12-10T15:00:00.000Z'));
    const occurrence = { kind: 'occurrence' as const, id: newId() };
    await changeAbsence(w.t.ctx, { absenceId: recorded.id, occurrenceRef: occurrence }, { expectedVersion: recorded.version });
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).occurrenceRef).toEqual(occurrence);

    const timeOnly = await w.t.asUser({ id: 'time-only' }, { permissions: 'all' });
    await grantFor(w.t, timeOnly, { capabilities: [VIEW], dataClasses: ['time', 'directory'] });
    expect(await absence(timeOnly.ctx, { absenceId: recorded.id })).toMatchObject({ occurrenceRef: null, nexusRecognisedOn: null });
  });
});

describe('a Recognised Nexus', () => {
  it('is recorded and published once per recognition, and cleared when the correction is undone', async () => {
    const w = await leavesWorld();
    const occurrence = { kind: 'occurrence' as const, id: newId() };
    const recorded = await sickness(w, '2026-11-20', '2026-11-27', { occurrenceRef: occurrence });
    expect(await nexusEvents(w, recorded.id)).toEqual([]);

    const corrected = await expectAuditEvent(w.t, { action: 'time-off.absence.corrected', subject: { kind: 'time_off_absence', id: recorded.id } },
      () => correctAbsence(w.t.ctx, { absenceId: recorded.id, typeCode: 'br.work_accident', reason: 'Nexo reconhecido pela perícia' }, { expectedVersion: recorded.version }));
    expect(await nexusEvents(w, recorded.id)).toEqual([{
      data: { absenceId: recorded.id, relationshipId: w.worker.relationshipId, legalEntityId: w.entityId, recognisedOn: '2026-11-14', occurrenceRef: occurrence },
    }]);
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).nexusRecognisedOn).toBe('2026-11-14');

    // Another correction that keeps the accident is no new recognition.
    const later = await correctAbsence(w.t.ctx, { absenceId: recorded.id, endsOn: day('2026-11-26'), reason: 'Data de alta corrigida' }, { expectedVersion: corrected.version });
    expect(await nexusEvents(w, recorded.id)).toHaveLength(1);

    const undone = await correctAbsence(w.t.ctx, { absenceId: recorded.id, typeCode: 'br.sickness', reason: 'Perícia revista' }, { expectedVersion: later.version });
    expect((await absence(w.t.ctx, { absenceId: recorded.id })).nexusRecognisedOn).toBeNull();
    await correctAbsence(w.t.ctx, { absenceId: recorded.id, typeCode: 'br.work_accident', reason: 'Recurso acolhido' }, { expectedVersion: undone.version });
    expect(await nexusEvents(w, recorded.id)).toHaveLength(2);
    await settle(w);
  });

  it('is not one when the absence was recorded as an accident, nor when an unpaid leave becomes one', async () => {
    const w = await leavesWorld();
    const accident = await recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.work_accident', startsOn: day('2026-11-20'), endsOn: day('2026-11-22') });
    await correctAbsence(w.t.ctx, { absenceId: accident.id, endsOn: day('2026-11-23'), reason: 'Data corrigida' }, { expectedVersion: accident.version });
    expect(await nexusEvents(w, accident.id)).toEqual([]);
    const unpaid = await recordAbsence(w.t.ctx, { relationshipId: w.colleague.relationshipId, typeCode: 'br.unpaid_leave', startsOn: day('2026-11-20'), endsOn: day('2026-11-22') });
    await correctAbsence(w.t.ctx, { absenceId: unpaid.id, typeCode: 'br.work_accident', reason: 'Registrado com o tipo errado' }, { expectedVersion: unpaid.version });
    expect(await nexusEvents(w, unpaid.id)).toEqual([]);
  });

  it('a past correction still asks for the preview first', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-11-24');
    w.clock.set(Instant.parse('2026-12-10T15:00:00.000Z'));
    const input = { absenceId: recorded.id, typeCode: 'br.work_accident', reason: 'Nexo reconhecido' };
    await expect(correctAbsence(w.t.ctx, input, { expectedVersion: recorded.version })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.time_off.absences.errors.preview_required' });
    const preview = await previewAbsenceChange(w.t.ctx, { action: 'correct', ...input });
    await correctAbsence(w.t.ctx, { ...input, previewToken: preview.token }, { expectedVersion: recorded.version });
    expect(await nexusEvents(w, recorded.id)).toEqual([expect.objectContaining({ data: expect.objectContaining({ recognisedOn: '2026-12-10', occurrenceRef: null }) })]);
  });
});

describe('the Protection Facts read for occupational health, as data', () => {
  type Viewer = 'physician' | 'oh_without_class' | 'hr_time_off' | 'time_off_only' | 'manager' | 'colleague';
  type Outcome = 'basis' | 'window' | 'hidden' | 'refused';

  /** What each viewer gets of the worker's pregnancy notice through `protectionFacts`. */
  const CASES: Readonly<Record<Viewer, Outcome>> = {
    // A Grant of occupational health's capability carrying `health_occupational`.
    physician: 'basis',
    // The same capability without the class: "protected" and the window.
    oh_without_class: 'window',
    // HR's Grant names time off's capabilities only: nothing through occupational health's read.
    hr_time_off: 'hidden',
    // Without occupational health's Host Permission at all.
    time_off_only: 'refused',
    // Occupational Health's specialist capability has no derived reporting-line reach.
    manager: 'hidden',
    // Outside every population.
    colleague: 'hidden',
  };

  let w: LeavesWorld;
  const viewers = new Map<Viewer, TestContext>();

  beforeAll(async () => {
    w = await leavesWorld();
    await recordPregnancyNotice(w.t.ctx, { relationshipId: w.worker.relationshipId, confirmedOn: day('2026-10-05'), expectedOn: day('2027-05-20') });
    const physician = await w.t.asUser({ id: 'physician' }, { permissions: [OH_VIEW, 'huvela.health_occupational.read'] });
    await grantFor(w.t, physician, { capabilities: [OH_VIEW] });
    viewers.set('physician', physician);
    const withoutClass = await w.t.asUser({ id: 'oh-assistant' }, { permissions: [OH_VIEW, 'huvela.health_occupational.read'] });
    await grantFor(w.t, withoutClass, { capabilities: [OH_VIEW], dataClasses: ['directory', 'employment', 'time'] });
    viewers.set('oh_without_class', withoutClass);
    viewers.set('hr_time_off', w.t);
    const timeOffOnly = await w.t.asUser({ id: 'time-off-only' }, { permissions: [VIEW, MANAGE, 'huvela.health_occupational.read'] });
    await grantFor(w.t, timeOffOnly, { capabilities: [VIEW, MANAGE] });
    viewers.set('time_off_only', timeOffOnly);
    const manager = await w.t.asUser({ id: 'marta' }, { permissions: [OH_VIEW, 'huvela.team.use', 'huvela.health_occupational.read'] });
    await linkFor(w.t, manager, w.manager.personId);
    viewers.set('manager', manager);
    viewers.set('colleague', await sessionOf(w, w.colleague, 'caio', [OH_VIEW, 'huvela.health_occupational.read']));
  });

  it.each(Object.entries(CASES) as [Viewer, Outcome][])('%s gets %s', async (key, expected) => {
    const read = await protectionFacts(viewers.get(key)!.ctx, { relationshipId: w.worker.relationshipId, date: day('2026-11-14') })
      .then(value => ({ value }), (error: unknown) => ({ error }));
    let outcome: Outcome;
    if ('error' in read) {
      if (!HuvelaError.is(read.error, 'no_permission') && !HuvelaError.is(read.error, 'no_access')) throw read.error;
      outcome = 'refused';
    }
    else {
      const [fact] = read.value;
      outcome = !fact ? 'hidden' : fact.basis === 'pregnancy' ? 'basis' : 'window';
      if (fact) expect(fact).toMatchObject({ windowFrom: '2026-10-05', state: 'confirmed' });
    }
    expect(outcome).toBe(expected);
  });

  it('reads only the facts whose window covers the date', async () => {
    expect(await protectionFacts(viewers.get('physician')!.ctx, { relationshipId: w.worker.relationshipId, date: day('2026-09-30') })).toEqual([]);
  });
});

describe('the return check', () => {
  async function ceasedBenefit(w: LeavesWorld) {
    const recorded = await sickness(w, '2026-11-20', '2027-01-31');
    await settle(w);
    const [opened] = await w.t.db.select().from(timeOffBenefitCase).where(eq(timeOffBenefitCase.absenceId, recorded.id));
    const requested = await recordBenefitStep(w.t.ctx, { benefitCaseId: opened!.id, state: 'requested' }, { expectedVersion: opened!.version });
    const granted = await recordBenefitStep(w.t.ctx, { benefitCaseId: opened!.id, state: 'granted', decidedOn: day('2026-12-12') }, { expectedVersion: requested.version });
    const ceased = await recordBenefitStep(w.t.ctx, { benefitCaseId: opened!.id, state: 'ceased', ceasedOn: day('2027-01-10') }, { expectedVersion: granted.version });
    return { absenceId: recorded.id, returnCaseId: ceased.returnCaseId };
  }

  it('says `unknown` while no area answers', async () => {
    const w = await leavesWorld();
    const { absenceId, returnCaseId } = await ceasedBenefit(w);
    const panel = await leaveDetail(w.t.ctx, { absenceId });
    expect(panel.returnCheck).toEqual({ examRequired: true, fitness: 'unknown' });
    expect(panel.returnCases).toEqual([expect.objectContaining({ id: returnCaseId, fitness: 'unknown' })]);
  });

  it('says `pending` when occupational health has an exam scheduled, and follows its answer on the open case', async () => {
    const w = await leavesWorld();
    let answer: 'pending' | 'fit' = 'pending';
    const asked: { relationshipId: Id; absenceId: Id }[] = [];
    const unregister = registerFitnessForReturn(async (_ctx, input) => {
      asked.push(input);
      return answer;
    });
    try {
      const { absenceId, returnCaseId } = await ceasedBenefit(w);
      expect(returnCaseId).not.toBeNull();
      expect(asked).toContainEqual({ relationshipId: w.worker.relationshipId, absenceId });
      const pending = await leaveDetail(w.t.ctx, { absenceId });
      expect(pending.returnCheck).toEqual({ examRequired: true, fitness: 'pending' });
      expect(pending.returnCases).toEqual([expect.objectContaining({ fitness: 'pending', state: 'open' })]);
      answer = 'fit';
      expect((await leaveDetail(w.t.ctx, { absenceId })).returnCases).toEqual([expect.objectContaining({ fitness: 'fit' })]);
    }
    finally {
      unregister();
    }
  });
});

describe('the Designated Reviewer\'s Grant constraints on certificates', () => {
  it('never reaches the reviewer\'s own certificate', async () => {
    const w = await leavesWorld();
    const rita = await designatedReviewer(w);
    const own = await submitMyCertificate(rita.user.ctx, { startsOn: day('2026-11-13'), file: PHOTO });
    expect((await certificateQueue(rita.user.ctx, {})).items.map(item => item.id)).not.toContain(own.id);
    await expect(reviewCertificate(rita.user.ctx, { certificateId: own.id, decision: 'accepted' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
    await expect(openCertificateFile(rita.user.ctx, { certificateId: own.id, reason: 'Conferir' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('gives nothing once the Grant has ended', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const rita = await designatedReviewer(w);
    const certificate = await submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), file: PHOTO });
    expect((await certificateQueue(rita.user.ctx, {})).items.map(item => item.id)).toEqual([certificate.id]);
    w.clock.set(Instant.parse('2027-07-02T15:00:00.000Z'));
    expect((await certificateQueue(rita.user.ctx, {})).items).toEqual([]);
    await expect(reviewCertificate(rita.user.ctx, { certificateId: certificate.id, decision: 'accepted' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
  });

  it('refuses a Grant of the reviewer profile that runs longer than twelve months', async () => {
    const w = await leavesWorld();
    await sessionOf(w, w.reviewer, 'rita', [VIEW, CERTIFICATES, REQUEST]);
    const admin = await accessAdministrator(w.t);
    const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'time-off.medical_certificate_reviewer')!;
    const policy = await createPolicy(w.t.ctx, {
      legalEntityId: w.entityId,
      title: 'Termo de confidencialidade de atestados',
      text: 'Os atestados abertos ficam em sigilo.',
      members: { list: [{ relationshipId: w.reviewer.relationshipId }] },
    });
    const grant = { userId: 'rita', profileId: profile.id, kind: 'temporary' as const, reason: 'Revisão de atestados', constraints: { requiresAcceptance: { policy: policy.id } } };
    await expect(grantAccess(admin.ctx, { ...grant, until: day('2028-01-31') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: expect.stringContaining('grant_too_long') });
    expect(await grantAccess(admin.ctx, { ...grant, until: day('2027-10-31') })).toMatchObject({ id: expect.any(String) });
  });
});

describe('the retention of certificate files', () => {
  async function certificatesOf(w: LeavesWorld) {
    return (await w.t.db.select({ id: timeOffCertificate.id, absenceId: timeOffCertificate.absenceId }).from(timeOffCertificate)
      .where(eq(timeOffCertificate.organizationId, w.t.organization.id))).map(row => row.absenceId);
  }

  async function filesOf(w: LeavesWorld) {
    return (await w.t.db.select({ id: document.id }).from(document)
      .where(and(eq(document.organizationId, w.t.organization.id), eq(document.typeCode, 'sick_note')))).length;
  }

  it('keeps the files while the absence runs, restricts them from its last day, and disposes of one absence\'s files five years on', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const first = await submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), endsOn: day('2026-11-16'), file: PHOTO });
    const second = await sickness(w, '2026-12-01', '2026-12-04');
    await submitMyCertificate(cleide.ctx, { absenceId: second.id, file: PHOTO });
    await settle(w);
    const recordOf = (absenceId: Id) => ({ activity: 'time-off.certificates', legalEntityId: w.entityId, personId: w.worker.personId, instance: { kind: absenceKind, id: absenceId } });
    expect(await retentionStateOf(w.t.ctx, recordOf(first.absenceId!))).toMatchObject({ state: 'active' });

    // The day after the first absence ends, its certificates' purpose ends; the second still runs.
    w.clock.set(Instant.parse('2026-11-17T12:00:00.000Z'));
    await runDue(w.t.ctx);
    expect(await retentionStateOf(w.t.ctx, recordOf(first.absenceId!))).toMatchObject({ state: 'retained_restricted', anchor: '2026-11-16', dueOn: '2031-11-16', awaitingValidation: true });
    expect(await retentionStateOf(w.t.ctx, recordOf(second.id))).toMatchObject({ state: 'active' });

    // Extending the absence brings the clock back.
    const extended = await changeAbsence(w.t.ctx, { absenceId: first.absenceId!, endsOn: day('2026-11-20') }, { expectedVersion: (await absence(w.t.ctx, { absenceId: first.absenceId! })).version, previewToken: (await previewAbsenceChange(w.t.ctx, { action: 'change', absenceId: first.absenceId!, endsOn: day('2026-11-20') })).token });
    expect(extended.endsOn).toBe('2026-11-20');
    await settle(w);
    expect(await retentionStateOf(w.t.ctx, recordOf(first.absenceId!))).toMatchObject({ state: 'active' });
    w.clock.set(Instant.parse('2026-11-21T12:00:00.000Z'));
    await runDue(w.t.ctx);
    expect(await retentionStateOf(w.t.ctx, recordOf(first.absenceId!))).toMatchObject({ state: 'retained_restricted', anchor: '2026-11-20', dueOn: '2031-11-20' });

    w.clock.set(Instant.parse('2031-11-21T12:00:00.000Z'));
    expect(await filesOf(w)).toBe(2);
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    const ours = batch.items.filter(item => item.instance?.kind === 'time_off_absence');
    expect(ours).toEqual([expect.objectContaining({ personId: w.worker.personId, instance: { kind: 'time_off_absence', id: first.absenceId }, outcome: 'pending' })]);
    await approveDisposal(w.t.ctx, { batchId: batch.id });
    await executeDisposal(w.t.ctx, { batchId: batch.id });

    expect(await certificatesOf(w)).toEqual([second.id]);
    expect(await filesOf(w)).toBe(1);
    const [kept] = await w.t.db.select({ id: timeOffAbsence.id }).from(timeOffAbsence).where(eq(timeOffAbsence.id, first.absenceId!));
    expect(kept?.id).toBe(first.absenceId);
    expect(await retentionStateOf(w.t.ctx, recordOf(first.absenceId!))).toMatchObject({ state: 'disposed' });
  });

  it('keeps an accident\'s certificate with the Accident Report: a sickness corrected to an accident resumes its clock', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const certificate = await submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), endsOn: day('2026-11-13'), file: PHOTO });
    w.clock.set(Instant.parse('2026-11-15T12:00:00.000Z'));
    await runDue(w.t.ctx);
    const record = { activity: 'time-off.certificates', legalEntityId: w.entityId, personId: w.worker.personId, instance: { kind: absenceKind, id: certificate.absenceId! } };
    expect(await retentionStateOf(w.t.ctx, record)).toMatchObject({ state: 'retained_restricted' });
    const row = await absence(w.t.ctx, { absenceId: certificate.absenceId! });
    const input = { absenceId: row.id, typeCode: 'br.work_accident', reason: 'Nexo reconhecido' };
    const preview = await previewAbsenceChange(w.t.ctx, { action: 'correct', ...input });
    await correctAbsence(w.t.ctx, { ...input, previewToken: preview.token }, { expectedVersion: row.version });
    await settle(w);
    expect(await retentionStateOf(w.t.ctx, record)).toMatchObject({ state: 'active' });
  });
});
